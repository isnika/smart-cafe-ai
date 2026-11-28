"""RAG pipeline: làm sạch lịch sử -> viết lại câu hỏi -> truy xuất -> trả lời có căn cứ."""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import re
from typing import Callable, Protocol

from src.app.core.config import get_settings

from .context import build_conversation_context
from .intent import (
    PRODUCT_INTENTS,
    Intent,
    IntentDecision,
    classify_compound_intents,
    classify_intent,
    fallback_for_intent,
    is_booking_detail_submission,
    is_booking_query,
    price_sort_direction,
)
from .live_data import OperationalDataClient, format_catalog_answer, format_order_answer
from .llm import ExtractiveLLM, get_llm
from .normalize import (
    canonicalize_query,
    contextualize_followup,
    fold_text,
    needs_llm_rewrite,
    search_tokens,
)
from .prompts import (
    ACKNOWLEDGEMENT_ANSWER,
    CONDENSE_SYSTEM,
    CONDENSE_USER,
    CAPABILITIES_ANSWER,
    CHITCHAT_ANSWER,
    COMPLAINT_ANSWER,
    COMPLAINT_REPEAT_ANSWER,
    FALLBACK_ANSWER,
    GREETING_ANSWER,
    IDENTITY_ANSWER,
    NEGATION_ANSWER,
    NATURALIZE_SYSTEM,
    NATURALIZE_USER,
    OUT_OF_SCOPE_ANSWER,
    SYSTEM_PROMPT,
    RECOMMENDATION_SYSTEM_RULES,
    USER_TEMPLATE,
)
from .recommendation_tool import (
    GET_RECOMMENDATIONS_TOOL,
    call_recommendations_tool,
    deterministic_recommendation_answer,
    recommendation_prompt_result,
    serialise_tool_result,
)
from .retriever import (
    Retriever,
    SearchHit,
    get_retriever,
    is_customer_visible_chunk,
)
from .response import answer_prices_are_grounded, sanitize_generated_answer
from .schemas import ChatMessage, SourceChunk

logger = logging.getLogger(__name__)

TOP_K = max(1, min(int(os.getenv("RAG_TOP_K", "12")), 15))
MIN_SCORE = float(os.getenv("RAG_MIN_SCORE", "0.68"))
MAX_HISTORY_MESSAGES = 10
MAX_HISTORY_CHARS = 3200
MAX_STANDALONE_QUERY_CHARS = 500
MAX_CONTEXT_CHARS = 4800
LIVE_STATUS_UNAVAILABLE = (
    "Mình chưa kết nối được dữ liệu hiện tại để xác nhận trạng thái này. "
    "Bạn vui lòng kiểm tra trên website hoặc hỏi nhân viên Smart Café nhé."
)
ACTION_UNAVAILABLE = (
    "Mình chưa thể thực hiện thao tác này trong cuộc chat vì chưa có kết nối "
    "hệ thống tương ứng. Bạn vui lòng thực hiện trên website hoặc liên hệ nhân viên nhé."
)
BOOKING_ACTION_UNAVAILABLE = (
    "Mình chưa thể thực hiện hoặc xác nhận yêu cầu đặt bàn trong cuộc chat này vì "
    "chưa có công cụ gửi yêu cầu. Bạn vui lòng gửi qua mục Đặt bàn hoặc Hỗ trợ trên "
    "website nhé."
)

# Các intent fact lookup có thể format trực tiếp từ context. Việc không gọi
# model sinh cho nhóm này giảm latency/token và giữ nguyên các điều kiện như
# "nếu quán hỗ trợ" thay vì để LLM vô tình khẳng định quá mức.
DIRECT_ANSWER_INTENTS = frozenset({
    Intent.PRODUCT_AVAILABILITY,
    Intent.PRODUCT_PRICE,
    Intent.PRODUCT_DETAIL,
    Intent.PRODUCT_INFO,
    Intent.PRODUCT_INTEREST,
    Intent.CUSTOMIZE_DRINK,
    Intent.OPENING_HOURS,
    Intent.WIFI_QUERY,
    Intent.LOCATION_QUERY,
    Intent.STORE_INFO,
    Intent.SERVICE_QUERY,
    Intent.ORDER_INTENT,
    Intent.ORDER_ONLINE,
    Intent.ORDER_STATUS,
    Intent.DELIVERY_QUERY,
    Intent.PAYMENT_QUERY,
    Intent.PROMOTION_QUERY,
    Intent.CONTACT_QUERY,
    Intent.POLICY_QUERY,
    Intent.MENU_QUERY,
    Intent.PRODUCT_RECOMMENDATION,
    Intent.PRODUCT_FILTER,
    Intent.PRODUCT_COMPARISON,
})

NATURALIZE_INTENTS = frozenset({
    Intent.PRODUCT_DETAIL,
    Intent.PRODUCT_INFO,
    Intent.PRODUCT_INTEREST,
    Intent.CUSTOMIZE_DRINK,
    Intent.PRODUCT_RECOMMENDATION,
    Intent.PRODUCT_FILTER,
    Intent.PRODUCT_COMPARISON,
})

_COMPOUND_FOCUS_QUERIES = {
    Intent.OPENING_HOURS: "Quán mở cửa và đóng cửa lúc mấy giờ?",
    Intent.LOCATION_QUERY: "Địa chỉ quán ở đâu?",
    Intent.CONTACT_QUERY: "Hotline và cách liên hệ quán là gì?",
    Intent.WIFI_QUERY: "Quán có Wi-Fi không?",
    Intent.SERVICE_QUERY: "Quán có dịch vụ hoặc tiện ích này không?",
    Intent.DELIVERY_QUERY: "Quán có giao hàng không?",
    Intent.PAYMENT_QUERY: "Quán hỗ trợ thanh toán thế nào?",
    Intent.PROMOTION_QUERY: "Quán có khuyến mãi không?",
}


def _product_compound_clauses(question: str) -> tuple[tuple[str, IntentDecision], ...]:
    """Tách các ý sản phẩm độc lập khi một câu hỏi có nhiều thuộc tính."""
    canonical = canonicalize_query(question)
    clauses = [
        clause.strip(" ?.!,")
        for clause in re.split(r"\s+(?:và|va|voi|với|rồi)\s+|[,;]", canonical, flags=re.I)
        if clause.strip(" ?.!,")
    ]
    if len(clauses) < 2:
        return ()
    decisions = tuple((clause, classify_intent(clause)) for clause in clauses)
    if not all(decision.intent in PRODUCT_INTENTS for _, decision in decisions):
        return ()
    # Một câu "giá Matcha và Cà phê sữa" chỉ là một intent giá cho hai entity;
    # để resolver hiện có xử lý cả hai, không biến vế trần thành intent info.
    explicit = {
        decision.intent
        for _, decision in decisions
        if decision.intent not in {Intent.PRODUCT_INFO}
    }
    if len(explicit) < 2:
        return ()
    return decisions


class LLMClient(Protocol):
    async def generate(
        self, system: str, messages: list[dict], max_tokens: int = 800
    ) -> str: ...


def _format_context(hits: list[SearchHit], max_chars: int = MAX_CONTEXT_CHARS) -> str:
    """Giới hạn context để giảm độ trễ và tránh gửi quá nhiều dữ liệu cho LLM."""
    hits = _customer_visible_hits(hits)
    blocks: list[str] = []
    used = 0
    for hit in hits:
        block = hit.chunk.text
        remaining = max_chars - used
        if remaining <= 0:
            break
        if len(block) > remaining:
            if remaining > 120:
                blocks.append(block[:remaining])
            break
        blocks.append(block)
        used += len(block) + 7
    return "\n\n---\n\n".join(blocks)


def _format_prompt_history(history: list[dict]) -> str:
    """Đưa lịch sử đã làm sạch vào prompt mới mà không làm đổi contract messages."""
    return "\n".join(
        f"{item.get('role', 'user')}: {item.get('content', '').strip()}"
        for item in history
        if item.get("content", "").strip()
    )


def _render_user_prompt(
    *,
    intent: Intent | str,
    context: str,
    question: str,
    history: list[dict] | None = None,
    conversation_state: str = "",
    operation_result: str = "",
) -> str:
    """Render cả prompt schema cũ lẫn schema có state/history mở rộng."""
    return USER_TEMPLATE.format(
        intent=intent.value if isinstance(intent, Intent) else intent,
        history=_format_prompt_history(history or []),
        conversation_state=conversation_state,
        context=context,
        operation_result=operation_result,
        resolved_question=question,
        question=question,
    )


def _deduplicate_hits(hits: list[SearchHit]) -> list[SearchHit]:
    """Loại chunk gần trùng để giảm context và token mà không cần reranker."""
    selected: list[SearchHit] = []
    selected_tokens: list[set[str]] = []
    for hit in hits:
        tokens = set(search_tokens(hit.chunk.text))
        duplicated = False
        for previous in selected_tokens:
            union = tokens | previous
            similarity = len(tokens & previous) / len(union) if union else 1.0
            if similarity >= 0.88:
                duplicated = True
                break
        if not duplicated:
            selected.append(hit)
            selected_tokens.append(tokens)
    return selected


def _clean_history(history: list[ChatMessage]) -> list[dict]:
    """Giữ các lượt mới nhất trong ngân sách; không làm rơi context gần nhất."""
    newest_first: list[dict] = []
    remaining = MAX_HISTORY_CHARS
    for item in reversed(history[-MAX_HISTORY_MESSAGES:]):
        content = " ".join(item.content.split()).strip()
        if not content:
            continue
        if remaining <= 0:
            break
        content = content[:remaining]
        remaining -= len(content)
        newest_first.append({"role": item.role, "content": content})

    msgs: list[dict] = []
    for item in reversed(newest_first):
        role, content = item["role"], item["content"]

        if msgs and msgs[-1]["role"] == role:
            msgs[-1]["content"] += "\n" + content
        else:
            msgs.append({"role": role, "content": content})

    # Một lịch sử hợp lệ bắt đầu bằng user; loại bỏ assistant mở đầu bất thường.
    while msgs and msgs[0]["role"] != "user":
        msgs.pop(0)
    return msgs


def _last_assistant_answer(history: list[dict]) -> str:
    for item in reversed(history):
        if item.get("role") == "assistant":
            return str(item.get("content", "")).strip()
    return ""


def _last_meaningful_user_question(history: list[dict]) -> str:
    """Lấy câu hỏi nghiệp vụ gần nhất, bỏ các lượt ok/no/xác nhận ngắn."""
    ignored = {
        Intent.AFFIRMATION,
        Intent.NEGATION,
        Intent.CONFIRMATION,
        Intent.CHITCHAT,
        Intent.COMPLAINT,
    }
    for item in reversed(history):
        if item.get("role") != "user":
            continue
        content = str(item.get("content", "")).strip()
        if content and classify_intent(content).intent not in ignored:
            return content
    return ""


def _looks_like_order_code(value: str) -> bool:
    compact = value.strip()
    return bool(
        re.fullmatch(r"\d{1,20}", compact)
        or (
            re.fullmatch(r"[A-Za-z0-9-]{6,24}", compact)
            and re.search(r"\d", compact)
        )
    )


def _extract_order_code(value: str) -> str | None:
    if _looks_like_order_code(value):
        return value.strip()
    for candidate in re.findall(
        r"(?<!\w)(?:[A-Za-z0-9-]{6,24}|\d{1,20})(?!\w)", value
    ):
        if re.search(r"\d", candidate):
            return candidate
    return None


def _query_fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8", errors="ignore")).hexdigest()[:12]


def _fact_numbers(value: str) -> set[str]:
    return {
        re.sub(r"[.,]", "", match)
        for match in re.findall(r"(?<!\w)\d[\d.,]*", value)
    }


def _naturalization_is_safe(
    draft: str,
    rewritten: str,
    protected_phrases: tuple[str, ...],
    required_fact_phrases: tuple[str, ...] = (),
) -> bool:
    """Chặn rewrite làm thay đổi fact, sản phẩm hoặc mức độ chắc chắn."""
    if not rewritten or len(rewritten) > max(700, len(draft) * 3):
        return False
    if _fact_numbers(draft) != _fact_numbers(rewritten):
        return False
    folded_draft = fold_text(draft)
    folded_rewritten = fold_text(rewritten)
    uncertainty_groups = (
        ("chua",),
        ("khong the", "chua the"),
        ("tham khao",),
        ("xac nhan", "kiem tra"),
    )
    for group in uncertainty_groups:
        if any(cue in folded_draft for cue in group) and not any(
            cue in folded_rewritten for cue in group
        ):
            return False
    for phrase in protected_phrases:
        folded_phrase = fold_text(phrase)
        if folded_phrase in folded_draft and folded_phrase not in folded_rewritten:
            return False
    for phrase in required_fact_phrases:
        if fold_text(phrase) not in folded_rewritten:
            return False
    return True


def _required_source_facts(draft: str, sources: list[SourceChunk]) -> tuple[str, ...]:
    """Các field đã xuất hiện trong draft phải còn nguyên sau rewrite."""
    folded_draft = fold_text(draft)
    facts: list[str] = []
    field_pattern = re.compile(
        r"^\s*[-*]?\s*(?:Mô tả|Nhiệt độ|Caffeine|Giá(?: mẫu)?):\s*(.+)$",
        re.I | re.M,
    )
    for source in sources:
        for match in field_pattern.finditer(source.content):
            value = match.group(1).strip().rstrip(".")
            if len(value) >= 2 and fold_text(value) in folded_draft and value not in facts:
                facts.append(value)
    return tuple(facts)


def _order_code_answer(order_code: str) -> str:
    return (
        f"Mình đã nhận mã đơn {order_code.strip()}. Tuy nhiên chatbot chưa kết nối hệ thống "
        "đơn hàng để tra cứu; bạn vui lòng gửi mã này qua kênh đã đặt đơn hoặc cho nhân viên "
        "tại quầy để được kiểm tra trực tiếp nhé."
    )


def _intent_fallback(intent: Intent, history: list[dict]) -> str:
    return fallback_for_intent(intent, _last_assistant_answer(history))


def _is_why_followup(question: str) -> bool:
    folded = fold_text(question).strip(" ?!.\t")
    return folded in {"tai sao", "vi sao", "sao vay", "the thi sao"}


def _explain_previous_limit(
    question: str,
    previous_answer: str,
    current_product: str | None,
) -> str | None:
    """Giải thích giới hạn của lượt trước thay vì retrieval lại một câu "tại sao?"."""
    if not _is_why_followup(question) or not previous_answer:
        return None
    folded = fold_text(previous_answer)
    limitation_cues = (
        "chua co du lieu",
        "chua duoc xac nhan",
        "khong muon doan sai",
        "chua truy cap",
        "chua ket noi",
    )
    if not any(cue in folded for cue in limitation_cues):
        return None
    subject = current_product or "thông tin này"
    detail = (
        ", đặc biệt là mức ngọt hoặc khả năng giảm đường"
        if "ngot" in folded or "duong" in folded
        else ""
    )
    return (
        f"Vì hiện mình chưa có dữ liệu được xác nhận về {subject}{detail}, nên mình không muốn "
        "đoán sai hoặc khẳng định thay cho quán. Bạn có thể hỏi nhân viên để xác nhận "
        "thông tin này nhé!"
    )


def _looks_like_unknown_product_request(question: str) -> bool:
    """Nhận diện câu nhắc một món lạ để trả fallback phạm vi dữ liệu, không bịa."""
    folded = fold_text(question)
    if not re.search(r"\b(mon|loai)\b", folded):
        return False
    if re.search(r"\b(mon|loai)\s+(nao|gi|nay|do|kia|ngon)\b", folded):
        return False
    return bool(
        re.search(r"\b(mon|loai)\b.*\b(khong co|khong thay|ten la)\b", folded)
        or re.search(r"\b(mon|loai)\s+[a-z0-9]{3,}", folded)
    )


def _is_recommendation_tool_request(question: str) -> bool:
    """Recognise the explicit menu-discovery wording for the tool path.

    Older product-advice questions such as ``Gợi ý Matcha Latte`` continue to
    use the existing grounded menu lookup; generic discovery wording is routed
    to the recommendation system.
    """
    folded = fold_text(question)
    return (
        "gioi thieu" in folded
        or "nen uong" in folded
        or bool(re.search(r"\bgoi y\b.*\b(mon|uong|vai)\b", folded))
        or bool(re.search(r"\btu van\b.*\b(mon|uong)\b", folded))
    )


def _unknown_product_answer() -> str:
    return (
        "Mình chưa tìm thấy món này trong danh mục dữ liệu hiện có. Điều đó chưa đủ "
        "để kết luận quán không bán; bạn cho mình tên món đầy đủ hoặc hỏi nhân viên "
        "để xác nhận nhé!"
    )


def _is_ordering_source(hit: SearchHit) -> bool:
    """Keep ORDER_INTENT context focused on ordering, not table reservations."""
    heading = fold_text(hit.chunk.heading.split(" > ")[-1])
    text = fold_text(hit.chunk.text)
    if "kenh dat hang" in heading:
        return True
    return bool(
        "q:" in text
        and re.search(r"\bdat\s+(?:mon|hang)\b", text)
    )


def _customer_visible_hits(hits: list[SearchHit]) -> list[SearchHit]:
    return [hit for hit in hits if is_customer_visible_chunk(hit.chunk)]


def _focus_business_hits(hits: list[SearchHit], intent: Intent) -> list[SearchHit]:
    """Bỏ các chunk business cùng loại nhưng không liên quan đến câu hỏi."""
    if not hits or intent not in {
        Intent.OPENING_HOURS,
        Intent.WIFI_QUERY,
        Intent.LOCATION_QUERY,
        Intent.STORE_INFO,
        Intent.SERVICE_QUERY,
        Intent.ORDER_INTENT,
        Intent.ORDER_ONLINE,
        Intent.ORDER_STATUS,
        Intent.DELIVERY_QUERY,
        Intent.PAYMENT_QUERY,
        Intent.PROMOTION_QUERY,
        Intent.CONTACT_QUERY,
        Intent.POLICY_QUERY,
    }:
        return hits
    top_score = hits[0].score
    threshold = max(0.34, top_score * 0.62)
    focused = [hit for hit in hits if hit.score >= threshold]
    return focused[:6] or hits[:1]


def _focus_booking_hits(hits: list[SearchHit], question: str) -> list[SearchHit]:
    """Giữ FAQ/fact đúng ý đặt bàn trước khi format câu trả lời."""
    folded = fold_text(question)
    predicates: list[Callable[[str], bool]] = []
    if re.search(r"\b(den tre|tre gio|giu ban bao lau|bao lau.*giu)\b", folded):
        predicates.append(lambda text: "giu toi da" in text and "15 phut" in text)
    elif re.search(r"\b(phi|mat phi|chi phi)\b", folded):
        predicates.append(lambda text: "dat ban" in text and "khong mat phi" in text)
    elif re.search(r"\bonline\b|\bwebsite\b", folded):
        predicates.append(lambda text: "dat ban" in text and "online" in text)
    elif re.search(r"\bthong tin\b", folded):
        predicates.append(lambda text: "thong tin can co" in text)
    elif re.search(r"\b(giu ban|dat ban)\b", folded):
        predicates.append(lambda text: "dat ban" in text or "giu ban" in text)

    for predicate in predicates:
        focused = [hit for hit in hits if predicate(fold_text(hit.chunk.text))]
        if focused:
            return focused[:4]
    return hits


def _is_live_status_query(question: str, intent: Intent) -> bool:
    folded = fold_text(question)
    if re.search(r"\b(nhan tien|chuyen tien roi|xac nhan giao dich|da nhan)\b", folded):
        return True
    if re.search(
        r"\b(da|chua)\b.*\b(hoan tien|huy don|doi mon|thanh toan)\b",
        folded,
    ):
        return True
    if intent is Intent.PRODUCT_AVAILABILITY:
        return bool(re.search(r"\b(con|ton|het|so luong)\b", folded))
    if intent is Intent.SERVICE_QUERY:
        return bool(re.search(
            r"\b(bay gio|hien tai|luc nay|con ban|ban trong|cho trong)\b",
            folded,
        ))
    if re.search(r"\b(bao nhieu diem|so diem|diem cua toi|diem tich luy)\b", folded):
        return True
    return False


def _is_mutating_request(question: str, intent: Intent) -> bool:
    folded = fold_text(question)
    if re.search(
        r"\b(dat ban|tao don|sua don|huy don|doi mon|hoan tien|hoan don)\b.*"
        r"\b(giup|cho minh|cho toi|thuc hien)\b",
        folded,
    ):
        return True
    if re.search(
        r"\btao(?:\s+\w+){0,3}\s+don\b|\b(dat giup|dat cho minh)\b|"
        r"\b(dat ban|giu ban)\b.*\b(giup|cho minh|cho toi|thuc hien)\b",
        folded,
    ):
        return True
    return intent is Intent.POLICY_QUERY and bool(re.search(
        r"\b(huy don|doi mon|hoan tien|hoan don)\b.*\b(giup|cho minh|cho toi|thuc hien)\b",
        folded,
    ))


def _is_booking_action_request(question: str) -> bool:
    """Phân biệt yêu cầu thực hiện đặt bàn với câu hỏi về chính sách đặt bàn."""
    folded = fold_text(question)
    if not is_booking_query(question):
        return False
    if re.search(r"\b(co the|nhan|co)\b.*\b(dat ban|giu ban)\b", folded):
        return False
    return bool(
        re.search(r"\b(muon|xin|can)\s+(?:dat ban|giu ban)\b", folded)
        or re.search(
            r"\b(dat ban|giu ban)\b.*\b(cho minh|cho toi|nhom\s*\d+|\d+\s*nguoi|hom nay|toi nay|nhe)\b",
            folded,
        )
    )


def _looks_like_booking_details(question: str) -> bool:
    """Nhận diện slot đặt bàn đã gửi để không hỏi tiếp khi không có tool."""
    folded = fold_text(question)
    return bool(
        re.search(r"\b\d{9,11}\b", folded)
        or re.search(r"\b\d+\s*nguoi\b", folded)
        or re.search(r"\b(ngay|thu|luc|gio|h)\b", folded)
        or ("," in question and len(search_tokens(question)) >= 2)
    )


def _looks_like_complete_booking_submission(question: str) -> bool:
    """Nhận diện đủ slot đặt bàn ngay cả khi client gửi thiếu history."""
    return is_booking_detail_submission(question)


def _booking_action_answer(question: str) -> str:
    number = re.search(r"\b(\d+)\s*nguoi\b", fold_text(question))
    if number and int(number.group(1)) > 6:
        return (
            "Nhóm trên 6 người cần nhân viên xác nhận khả năng sắp xếp. "
            f"{BOOKING_ACTION_UNAVAILABLE}"
        )
    return BOOKING_ACTION_UNAVAILABLE


def _is_channel_selection(question: str) -> bool:
    folded = fold_text(question)
    return bool(
        re.search(
            r"\b(dat|mua|goi)\b.*\b(website|quay|ung dung|app)\b",
            folded,
        )
        or re.search(
            r"\b(tai|o|tren|qua)\s+(website|quay|ung dung|app)\b",
            folded,
        )
    )


def _retrieval_query_for_intent(question: str, intent: Intent) -> str:
    """Thêm các từ khóa rõ ràng khi câu ngắn quá chung cho lexical search."""
    folded = fold_text(question)
    additions: list[str] = []
    if intent is Intent.SERVICE_QUERY:
        if is_booking_query(question):
            if re.search(r"\b(den tre|tre gio|giu ban bao lau|bao lau.*giu)\b", folded):
                additions.append(
                    "đến trễ sau giờ đã xác nhận bàn được giữ tối đa 15 phút"
                )
            elif re.search(r"\b(phi|mat phi|chi phi)\b", folded):
                additions.append("đặt bàn thông thường không mất phí")
            else:
                additions.append(
                    "đặt bàn nhóm giữ bàn tối đa 15 phút không mất phí Đặt bàn Hỗ trợ"
                )
        service_aliases = (
            ("bao nhieu cho", "chỗ ngồi khoảng 40 chỗ trong nhà ngoài trời"),
            ("phong rieng", "phòng riêng không gian"),
            ("yen tinh", "học tập làm việc yên tĩnh âm lượng"),
            ("hop online", "họp trực tuyến dùng tai nghe âm lượng"),
            ("doi ban", "quán đông điều chỉnh chỗ ngồi"),
            ("mang cho", "thú cưng khu vực ngoài trời dây dắt"),
            ("thu cung", "thú cưng khu vực ngoài trời dây dắt"),
            ("quay quang cao", "chụp ảnh thương mại quay phim thiết bị"),
            ("thue rieng", "cho thuê riêng toàn bộ không gian"),
            ("gui xe", "chỗ để xe máy phía trước miễn phí"),
            ("hut thuoc", "hút thuốc thuốc lá điện tử trong nhà ngoài trời"),
            ("thue ca quan", "cho thuê riêng toàn bộ không gian"),
            ("thue toan bo", "cho thuê riêng toàn bộ không gian"),
        )
        for cue, expansion in service_aliases:
            if cue in folded:
                additions.append(expansion)
    elif intent is Intent.WIFI_QUERY and any(
        cue in folded for cue in ("livestream", "4k", "toc do", "chat luong mang")
    ):
        additions.append("Wi-Fi tốc độ mạng phù hợp mọi nhu cầu")
    elif intent is Intent.DELIVERY_QUERY:
        delivery_aliases = (
            ("cam ket", "thời gian chuẩn bị 10 20 phút dự kiến"),
            ("10 phut", "thời gian chuẩn bị 10 20 phút dự kiến"),
            ("bao lau giao", "tổng thời gian giao 30 60 phút thời tiết giao thông"),
            ("freeship", "miễn phí giao hàng mặc định"),
        )
        for cue, expansion in delivery_aliases:
            if cue in folded:
                additions.append(expansion)
    elif intent is Intent.PROMOTION_QUERY and "diem" in folded:
        additions.append("thành viên tích điểm 10.000đ đơn hoàn tất 12 tháng")
    return f"{question} {' '.join(additions)}".strip() if additions else question


def _is_explicit_product_alternative(question: str, product_names: tuple[str, ...]) -> bool:
    """Recognise ``Còn <known product> thì sao?`` without borrowing the old product."""
    folded_question = fold_text(question)
    if not re.match(r"^\s*con\b", folded_question):
        return False
    return any(
        re.search(rf"(?<!\w){re.escape(fold_text(name))}(?!\w)", folded_question)
        for name in product_names
    )


def _contains_internal_guidance(text: str) -> bool:
    folded = fold_text(text)
    return any(marker in folded for marker in (
        "quy tac danh cho chatbot",
        "quy tac tra loi danh cho chatbot",
        "nguyen tac su dung du lieu",
        "products.csv",
        "policies/payment.md",
        "policies/refund.md",
    ))


class RAGPipeline:
    def __init__(
        self,
        retriever: Retriever | None = None,
        llm: LLMClient | None = None,
        fallback_llm: LLMClient | None = None,
        live_data: OperationalDataClient | None = None,
        naturalize_responses: bool | None = None,
        top_k: int = TOP_K,
        min_score: float = MIN_SCORE,
    ):
        self.retriever = retriever or get_retriever()
        explicit_llm = llm is not None
        self.llm = llm or get_llm()
        self.fallback_llm = fallback_llm or ExtractiveLLM()
        self.live_data = live_data or OperationalDataClient()
        self.top_k = max(1, min(int(top_k), 15))
        self.min_score = float(min_score)
        self.naturalize_responses = (
            get_settings().naturalize_responses and not explicit_llm
            if naturalize_responses is None
            else bool(naturalize_responses)
        )
        self.product_names = tuple(sorted({
            chunk.heading.split(" > ")[-1]
            for chunk in getattr(self.retriever, "chunks", [])
            if chunk.document_type == "product" and "Mã món:" in chunk.text
        }, key=len, reverse=True))

    async def _naturalize(
        self,
        draft: str,
        intent: Intent,
        context: str,
        sources: list[SourceChunk],
    ) -> str:
        if (
            not self.naturalize_responses
            or intent not in NATURALIZE_INTENTS
            or isinstance(self.llm, ExtractiveLLM)
            or not draft
        ):
            return draft
        protected = tuple(
            source.heading.split(" > ")[-1].strip()
            for source in sources
            if source.heading
        )
        required_facts = _required_source_facts(draft, sources)
        try:
            rewritten = await self.llm.generate(
                NATURALIZE_SYSTEM,
                [{
                    "role": "user",
                    "content": NATURALIZE_USER.format(intent=intent.value, draft=draft),
                }],
                max_tokens=240,
            )
        except Exception as exc:
            logger.warning(
                "Naturalizer không khả dụng; giữ câu grounded (error_type=%s)",
                type(exc).__name__,
            )
            return draft
        rewritten = sanitize_generated_answer(rewritten or "")
        if not _naturalization_is_safe(draft, rewritten, protected, required_facts):
            logger.warning("Naturalizer thay đổi fact; giữ câu grounded ban đầu")
            return draft
        if not answer_prices_are_grounded(rewritten, context):
            logger.warning("Naturalizer sinh giá không grounded; giữ câu ban đầu")
            return draft
        logger.info("Naturalizer được chấp nhận (intent=%s)", intent.value)
        return rewritten

    async def preload(self, warm_embeddings: bool = True, warm_llm: bool = False) -> None:
        """Nạp index/model trước khi readiness chuyển sang ready."""
        if warm_embeddings and not getattr(self.retriever, "_embedding_disabled", True):
            embed = getattr(self.retriever, "_embed", None)
            if callable(embed):
                try:
                    await asyncio.to_thread(embed, ["kiểm tra sẵn sàng"], "query: ")
                except ModuleNotFoundError as exc:
                    # Embeddings are an optional acceleration layer. The
                    # lexical/BM25 retriever remains valid when the optional
                    # sentence-transformers stack is not installed in a
                    # lightweight runtime image.
                    if exc.name not in {
                        "sentence_transformers",
                        "torch",
                        "transformers",
                    }:
                        raise
                    self.retriever._embedding_disabled = True
                    logger.warning(
                        "Không có dependency embedding; tiếp tục với lexical retrieval"
                    )
        if warm_llm and not isinstance(self.llm, ExtractiveLLM):
            await self.llm.generate(
                "Chỉ trả lời OK.",
                [{"role": "user", "content": "OK"}],
                max_tokens=1,
            )

    @staticmethod
    def _source_chunks(hits: list[SearchHit]) -> list[SourceChunk]:
        hits = _customer_visible_hits(hits)
        return [
            SourceChunk(
                source=hit.chunk.source,
                category=hit.chunk.category,
                heading=hit.chunk.heading,
                score=round(hit.score, 4),
                content=hit.chunk.text,
            )
            for hit in hits
        ]

    async def _answer_compound_business(
        self,
        question: str,
        decisions: tuple[IntentDecision, ...],
        category: str | None,
    ) -> tuple[str, list[SourceChunk]] | None:
        answers: list[str] = []
        collected: list[SearchHit] = []
        for decision in decisions:
            focused_question = _COMPOUND_FOCUS_QUERIES.get(decision.intent, question)
            hits = await asyncio.to_thread(
                self.retriever.search,
                focused_question,
                self.top_k,
                self.min_score,
                category,
                decision.intent,
            )
            hits = _deduplicate_hits(hits)
            if not hits:
                continue
            context = _format_context(hits)
            prompt = _render_user_prompt(
                intent=decision.intent,
                context=context,
                question=focused_question,
            )
            answer = await self.fallback_llm.generate(
                SYSTEM_PROMPT, [{"role": "user", "content": prompt}], max_tokens=180
            )
            answer = sanitize_generated_answer(answer or "")
            if answer and not _contains_internal_guidance(answer):
                answers.append(answer.rstrip(".!? "))
                collected.extend(hits)
        if len(answers) < 2:  # business compound
            return None
        unique_hits: list[SearchHit] = []
        seen: set[tuple[str, str]] = set()
        for hit in collected:
            key = (hit.chunk.source, hit.chunk.heading)
            if key not in seen:
                unique_hits.append(hit)
                seen.add(key)
        return ". ".join(answers) + ".", self._source_chunks(unique_hits)

    async def _answer_compound_product(
        self,
        clauses: tuple[tuple[str, IntentDecision], ...],
        category: str | None,
        branch_id: int | None = None,
    ) -> tuple[str, list[SourceChunk]] | None:
        """Trả đủ các ý sản phẩm, mỗi ý có context và nguồn riêng."""
        answers: list[str] = []
        collected: list[SearchHit] = []
        collected_sources: list[SourceChunk] = []
        for focused_question, decision in clauses:
            if self.live_data.enabled:
                live_catalog = await self.live_data.search_catalog(
                    focused_question, decision.intent, branch_id
                )
                if live_catalog is None:
                    continue
                live_answer, live_sources = format_catalog_answer(
                    decision.intent,
                    live_catalog.products,
                    branch_id,
                    price_sort_direction(focused_question),
                )
                if live_answer:
                    answers.append(live_answer.rstrip(".!? "))
                    collected_sources.extend(live_sources)
                continue
            hits = await asyncio.to_thread(
                self.retriever.search,
                focused_question,
                self.top_k,
                self.min_score,
                category,
                decision.intent,
            )
            hits = _deduplicate_hits(hits)
            if not hits:
                continue
            context = _format_context(hits)
            prompt = _render_user_prompt(
                intent=decision.intent,
                context=context,
                question=focused_question,
            )
            answer = await self.fallback_llm.generate(
                SYSTEM_PROMPT,
                [{"role": "user", "content": prompt}],
                max_tokens=220,
            )
            answer = sanitize_generated_answer(answer or "")
            if answer:
                answers.append(answer.rstrip(".! "))
                collected.extend(hits)
        if len(answers) < 2:
            return None
        if collected_sources:
            unique_sources: list[SourceChunk] = []
            seen_sources: set[tuple[str, str]] = set()
            for source in collected_sources:
                key = (source.source, source.heading)
                if key not in seen_sources:
                    unique_sources.append(source)
                    seen_sources.add(key)
            return (
                "Mình trả lời từng ý nhé: " + ". ".join(answers) + ".",
                unique_sources,
            )
        unique_hits: list[SearchHit] = []
        seen: set[tuple[str, str]] = set()
        for hit in collected:
            key = (hit.chunk.source, hit.chunk.heading)
            if key not in seen:
                unique_hits.append(hit)
                seen.add(key)
        return "Mình trả lời từng ý nhé: " + ". ".join(answers) + ".", self._source_chunks(unique_hits)

    async def _condense(self, question: str, history: list[dict]) -> str:
        """Viết lại câu hỏi nối tiếp; nếu model lỗi thì vẫn tiếp tục bằng câu hỏi gốc."""
        if not history:
            return question

        local_query = contextualize_followup(question, history)
        if local_query:
            return local_query[:MAX_STANDALONE_QUERY_CHARS]
        if not needs_llm_rewrite(question):
            return question

        hist_text = "\n".join(
            f"{'Khách' if item['role'] == 'user' else 'Bot'}: {item['content']}"
            for item in history
        )
        try:
            out = await self.llm.generate(
                CONDENSE_SYSTEM,
                [{
                    "role": "user",
                    "content": CONDENSE_USER.format(history=hist_text, question=question),
                }],
                max_tokens=120,
            )
            standalone = " ".join((out or "").split()).strip()
            if not standalone:
                return question
            return standalone[:MAX_STANDALONE_QUERY_CHARS]
        except Exception:
            logger.exception("Không viết lại được câu hỏi; sử dụng câu hỏi gốc")
            return question

    async def _answer_recommendation(
        self,
        question: str,
        history: list[dict],
        user_id: str | None,
    ) -> tuple[str, list[SourceChunk]]:
        """Run the recommendation tool with request context, then naturalize it."""

        result: dict = {"source": "best_seller", "items": []}
        answer = ""
        recommendation_system = f"{SYSTEM_PROMPT}\n{RECOMMENDATION_SYSTEM_RULES}"
        initial_messages = history + [{"role": "user", "content": question}]
        generate_with_tools = getattr(self.llm, "generate_with_tools", None)

        if callable(generate_with_tools):
            try:
                first = await generate_with_tools(
                    recommendation_system,
                    initial_messages,
                    [GET_RECOMMENDATIONS_TOOL],
                    max_tokens=120,
                )
                calls = first.get("tool_calls", []) if isinstance(first, dict) else []
                if calls:
                    tool_messages = initial_messages + [{
                        "role": "assistant",
                        "content": first.get("content") if isinstance(first, dict) else None,
                        "tool_calls": calls,
                    }]
                    for call in calls:
                        function = call.get("function", {}) if isinstance(call, dict) else {}
                        name = function.get("name")
                        raw_arguments = function.get("arguments", "{}")
                        try:
                            arguments = json.loads(raw_arguments) if isinstance(raw_arguments, str) else raw_arguments
                        except (TypeError, ValueError):
                            arguments = {}
                        if name == "get_recommendations":
                            result = call_recommendations_tool(
                                session_user_id=user_id,
                                arguments=arguments,
                            )
                        else:
                            result = {"source": "best_seller", "items": []}
                        tool_messages.append({
                            "role": "tool",
                            "tool_call_id": call.get("id", "recommendations"),
                            "name": "get_recommendations",
                            "content": serialise_tool_result(result),
                        })
                    answer = await self.llm.generate(
                        recommendation_system,
                        tool_messages,
                        max_tokens=280,
                    )
                else:
                    result = call_recommendations_tool(session_user_id=user_id, arguments={})
            except Exception as exc:
                logger.warning(
                    "Recommendation function-calling thất bại; chạy tool phía server (error_type=%s)",
                    type(exc).__name__,
                )
                result = call_recommendations_tool(session_user_id=user_id, arguments={})
        else:
            result = call_recommendations_tool(session_user_id=user_id, arguments={})

        if not answer:
            prompt = _render_user_prompt(
                intent=Intent.PRODUCT_RECOMMENDATION,
                context=recommendation_prompt_result(result),
                operation_result=recommendation_prompt_result(result),
                question=question,
                history=history,
            )
            try:
                answer = await self.llm.generate(
                    recommendation_system,
                    history + [{"role": "user", "content": prompt}],
                    max_tokens=280,
                )
            except Exception as exc:
                logger.warning(
                    "Recommendation naturalization thất bại; dùng câu trả lời grounded (error_type=%s)",
                    type(exc).__name__,
                )

        answer = sanitize_generated_answer(answer or "")
        items = result.get("items", []) if isinstance(result, dict) else []
        names = [
            fold_text(str(item.get("name", "")))
            for item in items
            if isinstance(item, dict) and item.get("name")
        ]
        if not items or not answer or any(name not in fold_text(answer) for name in names):
            answer = deterministic_recommendation_answer(result)
        logger.info(
            "Chat recommendation answered (source=%s, items=%d, user_present=%s)",
            result.get("source") if isinstance(result, dict) else "best_seller",
            len(items) if isinstance(items, list) else 0,
            bool(user_id),
        )
        sources = [
            SourceChunk(
                source="products.csv",
                category="recommendation",
                heading=str(item.get("name", "Món được gợi ý")),
                score=float(item.get("score", 0.0) or 0.0),
                content=(
                    f"* M\u00e3 m\u00f3n: {item.get('id', item.get('product_id', ''))}\n"
                    f"* Gi\u00e1: {item.get('price', item.get('price_vnd', ''))}\n"
                    f"* M\u00f4 t\u1ea3: {item.get('description', '')}"
                ),
            )
            for item in items
            if isinstance(item, dict) and item.get("name")
        ]
        return answer, sources

    async def answer(
        self,
        question: str,
        history: list[ChatMessage] | None = None,
        category: str | None = None,
        branch_id: int | None = None,
        authorization: str | None = None,
        user_id: str | None = None,
    ) -> tuple[str, list[SourceChunk]]:
        question = question.strip()
        if not question:
            return FALLBACK_ANSWER, []

        hist = _clean_history(history or [])
        conversation = build_conversation_context(hist, question, self.product_names)
        decision = classify_intent(question)
        compound_decisions = classify_compound_intents(question)
        confirming_previous = False
        normalized_question = canonicalize_query(question)
        resolver = getattr(self.retriever, "resolve_product_names", None)
        explicit_question_products = resolver(question) if callable(resolver) else ()
        if (
            explicit_question_products
            and _is_explicit_product_alternative(question, self.product_names)
            and conversation.last_intent in PRODUCT_INTENTS
            and decision.intent in {Intent.PRODUCT_INFO, Intent.UNKNOWN, Intent.FOLLOW_UP}
        ):
            # The current product is explicit evidence; inherit only the prior
            # product intent (price/availability/detail), never the old entity.
            decision = type(decision)(
                conversation.last_intent,
                0.90,
                "inherited-product-intent",
            )
        logger.info(
            "Phân loại chat (intent=%s, confidence=%.2f, rule=%s, query_id=%s, query_chars=%d)",
            decision.intent.value,
            decision.confidence,
            decision.matched_rule,
            _query_fingerprint(normalized_question),
            len(normalized_question),
        )
        if decision.intent is Intent.GREETING:
            return GREETING_ANSWER, []
        if decision.intent is Intent.CHITCHAT:
            return CHITCHAT_ANSWER, []
        if decision.intent is Intent.NEGATION:
            return NEGATION_ANSWER, []
        if decision.intent is Intent.COMPLAINT:
            previous = _last_assistant_answer(hist)
            answer = COMPLAINT_REPEAT_ANSWER if previous == COMPLAINT_ANSWER else COMPLAINT_ANSWER
            return answer, []
        if decision.intent is Intent.UNKNOWN and decision.matched_rule == "out-of-scope":
            return OUT_OF_SCOPE_ANSWER, []
        if decision.intent is Intent.IDENTITY:
            logger.info("Chat shortcut intent=IDENTITY branch=identity_no_retrieval")
            return IDENTITY_ANSWER, []
        if decision.intent is Intent.CAPABILITIES:
            logger.info("Chat shortcut intent=CAPABILITIES branch=capabilities_no_retrieval")
            return CAPABILITIES_ANSWER, []
        if _is_live_status_query(question, decision.intent):
            logger.info(
                "Chat guard intent=%s branch=live_status_unavailable",
                decision.intent.value,
            )
            return LIVE_STATUS_UNAVAILABLE, []
        if (
            decision.intent in {Intent.UNKNOWN, Intent.FOLLOW_UP, Intent.SERVICE_QUERY}
            and _looks_like_booking_details(question)
            and (
                conversation.booking_details_followup
                or _looks_like_complete_booking_submission(question)
            )
        ):
            logger.info("Booking details received without booking tool; no personal data logged")
            return _booking_action_answer(question), []
        if _is_booking_action_request(question):
            logger.info("Booking action requested without booking tool")
            return _booking_action_answer(question), []
        if _is_mutating_request(question, decision.intent):
            logger.info(
                "Chat guard intent=%s branch=mutation_without_tool",
                decision.intent.value,
            )
            return ACTION_UNAVAILABLE, []

        explanation = _explain_previous_limit(
            question,
            conversation.last_assistant_message or "",
            conversation.current_product,
        )
        if explanation:
            logger.info("Follow-up giải thích giới hạn lượt trước (intent=FOLLOW_UP)")
            explanation_sources: list[SourceChunk] = []
            previous_question = _last_meaningful_user_question(hist)
            if conversation.current_product and previous_question:
                focus = f"{conversation.current_product} {previous_question}"
                previous_hits = await asyncio.to_thread(
                    self.retriever.search,
                    focus,
                    self.top_k,
                    self.min_score,
                    category,
                    Intent.PRODUCT_DETAIL,
                )
                explanation_sources = self._source_chunks(_deduplicate_hits(previous_hits))
            return explanation, explanation_sources

        if compound_decisions:
            compound = await self._answer_compound_business(
                question, compound_decisions, category
            )
            if compound:
                return compound

        if decision.intent is Intent.PRODUCT_RECOMMENDATION and (
            user_id or _is_recommendation_tool_request(question)
        ):
            return await self._answer_recommendation(question, hist, user_id)

        product_clauses = _product_compound_clauses(question)
        if product_clauses:
            compound = await self._answer_compound_product(
                product_clauses, category, branch_id
            )
            if compound:
                return compound

        order_code = _extract_order_code(question)
        order_context = decision.intent is Intent.ORDER_STATUS or (
            conversation.pending_intent in {Intent.ORDER_STATUS, Intent.POLICY_QUERY}
        )
        if order_context and order_code:
            logger.info(
                "Đã nhận slot mã đơn (pending_intent=%s, order_code_hash=%s)",
                conversation.pending_intent.value if conversation.pending_intent else None,
                _query_fingerprint(order_code),
            )
            if self.live_data.enabled:
                if not authorization:
                    return (
                        "Để bảo vệ đơn hàng, bạn vui lòng đăng nhập hoặc dùng lại "
                        "kênh đã đặt đơn để mình xác minh trước khi tra cứu nhé.",
                        [],
                    )
                order = await self.live_data.lookup_order(order_code, authorization)
                if order:
                    return format_order_answer(order), []
                return (
                    "Mình chưa xác minh được đơn này. Bạn kiểm tra lại mã đơn "
                    "hoặc liên hệ qua kênh đã đặt đơn nhé.",
                    [],
                )
            return _order_code_answer(order_code), []

        if decision.intent is Intent.AFFIRMATION:
            if (
                conversation.pending_intent is Intent.PRODUCT_PRICE
                and conversation.current_product
            ):
                standalone = f"{conversation.current_product} giá bao nhiêu?"
                decision = type(decision)(
                    conversation.pending_intent,
                    0.99,
                    "confirmed-pending-question",
                )
            else:
                logger.info(
                    "Xác nhận ngắn không có hành động chờ; trả lời acknowledgement (candidates=%s)",
                    conversation.candidate_products,
                )
                return ACKNOWLEDGEMENT_ANSWER, []
        elif decision.intent is Intent.CONFIRMATION:
            previous_assistant = conversation.last_assistant_message or ""
            if conversation.current_product and (
                "gia" in set(search_tokens(previous_assistant))
                or re.search(r"\d[\d.]*\s*(?:đ|vnd|đồng)", previous_assistant, re.I)
            ):
                standalone = f"{conversation.current_product} giá bao nhiêu?"
                decision = type(decision)(Intent.PRODUCT_PRICE, 0.99, "verify-grounded-price")
            else:
                previous_question = _last_meaningful_user_question(hist)
                previous_decision = classify_intent(previous_question) if previous_question else None
                if not previous_decision or previous_decision.intent in {Intent.UNKNOWN, Intent.FOLLOW_UP}:
                    return _intent_fallback(Intent.CONFIRMATION, hist), []
                standalone = previous_question
                decision = type(decision)(
                    previous_decision.intent,
                    0.95,
                    "verify-previous-grounded-answer",
                )
                if (
                    decision.intent in PRODUCT_INTENTS
                    and conversation.current_product
                    and fold_text(conversation.current_product) not in fold_text(standalone)
                ):
                    standalone = f"{conversation.current_product} {standalone}"
            confirming_previous = True
        else:
            # Intent business/policy rõ ràng là một chuyển chủ đề độc lập. Chỉ dùng
            # history để rewrite câu về sản phẩm hoặc câu thật sự mơ hồ/follow-up.
            if decision.intent in PRODUCT_INTENTS or decision.intent in {Intent.UNKNOWN, Intent.FOLLOW_UP}:
                standalone = (
                    question
                    if explicit_question_products
                    else await self._condense(question, hist)
                )
            else:
                standalone = question
        explicit_products = ()
        if callable(resolver):
            explicit_products = resolver(standalone)
        if (
            decision.intent in PRODUCT_INTENTS
            and conversation.current_product
            and conversation.pending_question
            and not explicit_products
            and fold_text(conversation.current_product) not in fold_text(standalone)
        ):
            standalone = f"{conversation.current_product} {standalone}"[:MAX_STANDALONE_QUERY_CHARS]
        if (
            decision.intent is Intent.UNKNOWN
            and conversation.pending_intent is not None
            and hist
            and _is_channel_selection(question)
        ):
            previous_question = _last_meaningful_user_question(hist)
            if previous_question:
                standalone = f"{previous_question} {question}"[:MAX_STANDALONE_QUERY_CHARS]
                decision = type(decision)(
                    conversation.pending_intent,
                    0.88,
                    "inherited-pending-intent",
                )
        if decision.intent in {Intent.UNKNOWN, Intent.FOLLOW_UP} and standalone != question:
            contextual_decision = classify_intent(standalone)
            if contextual_decision.intent not in {Intent.UNKNOWN, Intent.FOLLOW_UP}:
                decision = contextual_decision
        if decision.intent is Intent.UNKNOWN and decision.matched_rule == "no-rule":
            resolved_products = resolver(standalone) if callable(resolver) else ()
            if resolved_products:
                decision = type(decision)(Intent.PRODUCT_INFO, 0.85, "catalog-product-match")
        if decision.intent is Intent.UNKNOWN:
            branch = "fallback_unknown_product" if _looks_like_unknown_product_request(standalone) else "fallback_clarify"
            logger.info(
                "Chat retrieval branch intent=%s matched_rule=%s chunks=0 top_score=0.0000 branch=%s",
                decision.intent.value,
                decision.matched_rule,
                branch,
            )
            if branch == "fallback_unknown_product":
                return _unknown_product_answer(), []
            return _intent_fallback(decision.intent, hist), []
        if (
            decision.intent is Intent.FOLLOW_UP
            and conversation.last_intent not in {Intent.UNKNOWN, Intent.FOLLOW_UP}
        ):
            decision = type(decision)(
                conversation.last_intent,
                0.80,
                "inherited-last-intent",
            )
        if decision.intent is Intent.FOLLOW_UP and not hist:
            logger.info(
                "Chat retrieval branch intent=%s matched_rule=%s chunks=0 top_score=0.0000 branch=fallback_no_history",
                decision.intent.value,
                decision.matched_rule,
            )
            return _intent_fallback(decision.intent, hist), []

        if decision.intent is Intent.FOLLOW_UP:
            # A follow-up that could not inherit a concrete previous intent is
            # still allowed to search the full retrievable KB after condense.
            retrieval_intent = Intent.UNKNOWN
        else:
            retrieval_intent = decision.intent

        logger.info(
            "Query rewrite (query_id=%s, rewritten_chars=%d, intent=%s)",
            _query_fingerprint(normalized_question), len(standalone), decision.intent.value,
        )
        logger.info(
            "Bắt đầu truy xuất chat (intent=%s, query_chars=%d, history_messages=%d, current_product=%s)",
            decision.intent.value,
            len(standalone),
            len(hist),
            conversation.current_product,
        )

        folded_standalone = fold_text(standalone)
        if decision.intent is Intent.PRODUCT_FILTER and re.search(
            r"\b(khong uong|khong dung|khong dung duoc|tranh)\b.*\b(sua|dairy|milk)\b",
            folded_standalone,
        ):
            return (
                "Mình chưa có dữ liệu thành phần đủ chi tiết để xác nhận món không sữa. "
                "Mình không muốn suy đoán về thành phần; bạn hỏi nhân viên để kiểm tra "
                "chính xác giúp mình nhé!",
                [],
            )
        if decision.intent is Intent.PRODUCT_DETAIL and re.search(
            r"\b(di ung|chat gay di ung|allergen|allergy)\b",
            folded_standalone,
        ):
            return (
                "Mình chưa có dữ liệu thành phần gây dị ứng đủ tin cậy để xác nhận món này "
                "an toàn. Bạn vui lòng xác nhận trực tiếp với quán trước khi dùng nhé!",
                [],
            )

        if decision.intent in {
            Intent.PRODUCT_PRICE,
            Intent.PRODUCT_AVAILABILITY,
            Intent.PRODUCT_COMPARISON,
            Intent.PRODUCT_FILTER,
            Intent.PRODUCT_DETAIL,
            Intent.PRODUCT_INFO,
            Intent.PRODUCT_INTEREST,
            Intent.MENU_QUERY,
            Intent.PRODUCT_RECOMMENDATION,
        }:
            live_catalog = await self.live_data.search_catalog(
                standalone, decision.intent, branch_id
            )
            if live_catalog is not None:
                live_answer, live_sources = format_catalog_answer(
                    decision.intent,
                    live_catalog.products,
                    branch_id,
                    price_sort_direction(standalone),
                )
                live_context = "\n".join(source.content for source in live_sources)
                live_answer = await self._naturalize(
                    live_answer,
                    decision.intent,
                    live_context,
                    live_sources,
                )
                return live_answer, live_sources
            if self.live_data.enabled:
                return (
                    "Mình chưa truy cập được menu và tình trạng hiện hành, "
                    "nên không dùng dữ liệu cũ để trả lời. Bạn vui lòng thử lại "
                    "sau hoặc hỏi nhân viên nhé!",
                    [],
                )

        retrieval_query = _retrieval_query_for_intent(standalone, decision.intent)
        try:
            hits = await asyncio.to_thread(
                self.retriever.search,
                retrieval_query,
                self.top_k,
                self.min_score,
                category,
                retrieval_intent,
            )
        except Exception:
            logger.exception("Truy xuất knowledge base thất bại")
            raise

        hits = _focus_business_hits(_customer_visible_hits(hits), decision.intent)
        if decision.intent is Intent.SERVICE_QUERY and is_booking_query(standalone):
            hits = _focus_booking_hits(hits, standalone)
        if decision.intent is Intent.ORDER_INTENT:
            # ORDER_INTENT metadata is shared by business FAQ chunks. Keep
            # booking-only answers out of an order request's context.
            hits = [hit for hit in hits if _is_ordering_source(hit)]

        if not hits:
            logger.info(
                "Chat retrieval branch intent=%s matched_rule=%s chunks=0 top_score=0.0000 branch=fallback_no_hits",
                decision.intent.value,
                decision.matched_rule,
            )
            if decision.intent is Intent.UNKNOWN and _looks_like_unknown_product_request(standalone):
                return _unknown_product_answer(), []
            return _intent_fallback(decision.intent, hist), []

        hits = _deduplicate_hits(hits)
        logger.info(
            "Retrieval hoàn tất (intent=%s, matched_rule=%s, hits=%d, top_score=%.4f, categories=%s, headings=%s)",
            decision.intent.value,
            decision.matched_rule,
            len(hits),
            hits[0].score if hits else 0.0,
            sorted({hit.chunk.document_type for hit in hits}),
            [hit.chunk.heading.split(" > ")[-1] for hit in hits[:5]],
        )
        context = _format_context(hits)
        conversation_state = "\n".join(
            value
            for value in (
                f"current_product: {conversation.current_product}"
                if conversation.current_product
                else "",
                f"pending_intent: {conversation.pending_intent.value}"
                if conversation.pending_intent
                else "",
                f"candidate_products: {', '.join(conversation.candidate_products)}"
                if conversation.candidate_products
                else "",
            )
            if value
        )
        user_msg = _render_user_prompt(
            intent=decision.intent,
            context=context,
            question=standalone,
            history=hist,
            conversation_state=conversation_state,
        )
        messages = hist + [{"role": "user", "content": user_msg}]
        answer = ""
        if decision.intent in DIRECT_ANSWER_INTENTS:
            answer = await self.fallback_llm.generate(
                SYSTEM_PROMPT,
                messages,
                max_tokens=280,
            )
            logger.info("Trả lời grounded trực tiếp cho intent=%s", decision.intent.value)
            if not answer:
                logger.info(
                    "Context không trả lời được fact lookup "
                    "(intent=%s, fallback_reason=unanswerable_context)",
                    decision.intent.value,
                )
                return _intent_fallback(decision.intent, hist), []

        if not answer:
            try:
                answer = await self.llm.generate(
                    SYSTEM_PROMPT,
                    messages,
                    max_tokens=280,
                )
            except Exception:
                # Ollama/OpenAI-compatible outage không làm endpoint mất hoàn toàn.
                # Fallback chỉ trích xuất dữ liệu đã retrieval nên không hallucination.
                logger.exception("LLM provider lỗi; sử dụng câu trả lời trích xuất có căn cứ")
                answer = await self.fallback_llm.generate(
                    SYSTEM_PROMPT,
                    messages,
                    max_tokens=280,
                )

        answer = sanitize_generated_answer(answer or "")
        if answer and confirming_previous:
            answer = f"Dạ, mình vừa kiểm tra lại theo thông tin hiện có: {answer}"
        if answer and not answer_prices_are_grounded(answer, context):
            logger.warning("Loại câu trả lời có giá không tồn tại trong context")
            answer = ""
        if not answer:
            answer = await self.fallback_llm.generate(
                SYSTEM_PROMPT,
                messages,
                max_tokens=280,
            )
            answer = sanitize_generated_answer(answer or "")
        if _contains_internal_guidance(answer):
            logger.warning("Loại câu trả lời chứa hướng dẫn nội bộ")
            return _intent_fallback(decision.intent, hist), []
        if not answer:
            answer = _intent_fallback(decision.intent, hist) or FALLBACK_ANSWER

        sources = self._source_chunks(hits)
        if decision.intent in DIRECT_ANSWER_INTENTS:
            answer = await self._naturalize(
                answer,
                decision.intent,
                context,
                sources,
            )
        logger.info(
            "Chat retrieval branch intent=%s matched_rule=%s chunks=%d top_score=%.4f branch=answered_from_retrieval",
            decision.intent.value,
            decision.matched_rule,
            len(hits),
            hits[0].score if hits else 0.0,
        )
        return answer, sources
