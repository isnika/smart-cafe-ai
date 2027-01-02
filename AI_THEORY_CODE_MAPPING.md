# Đối chiếu lý thuyết AI với mã nguồn Smart Café AI

## 1. Phạm vi và nguồn bằng chứng

Báo cáo này được lập từ source hiện tại, không sửa bất kỳ file Python nào trong ai-service.

- PDF được tìm thấy chính xác là ai-service/CSLT_AI.pdf, gồm 28 trang.
- Source được rà soát là toàn bộ các file Python hiện có trong ai-service (105 file .py, không tính __pycache__).
- Các dòng được dẫn theo số dòng hiện tại của file; khi source thay đổi, số dòng có thể dịch chuyển.
- Nhãn đánh giá:
  - Khớp lý thuyết: công thức và ý tưởng chính tương ứng với PDF.
  - Có điều chỉnh triển khai: cùng nguyên lý nhưng có thêm heuristic, chuẩn hóa, fallback hoặc giới hạn thực tế.
  - Khác với lý thuyết: cách tính chính trong code không phải công thức PDF.
  - Không tìm thấy trong PDF: code có chức năng nhưng tài liệu không trình bày công thức tương ứng.
  - Chỉ dùng thư viện có sẵn: code gọi mô hình/thư viện đã có, không tự huấn luyện trong runtime.

## 2. Tổng quan kiến trúc thực tế

Luồng tổng quát hiện tại:

~~~text
HTTP request
  ├─ /chat                         -> ChatService
  │                                  -> classify_intent
  │                                  -> live catalog/order hoặc Retriever
  │                                  -> RAGPipeline + LLM/extractive response
  ├─ /api/recommendation           -> recommendation route
  │                                  -> RecommendationService
  │                                  -> content / item-item CF / popularity / artifact
  └─ /forecasting                  -> ForecastingService
                                     -> revenue history
                                     -> baseline/tree evaluation
                                     -> forecast hoặc inventory policy
~~~

### 2.1 Điểm vào API

| Thành phần | Bằng chứng source | Vai trò |
|---|---|---|
| Khởi tạo router | ai-service/src/app/main.py:295-317 | Đăng ký chat, recommendation và forecasting |
| Chat | ai-service/src/app/api/routes/chat.py:210-234 | Nhận câu hỏi và gọi service chat |
| Recommendation | ai-service/src/app/api/routes/recommendation.py:102-155 | Kiểm tra mode/auth rồi gọi recommendation service |
| Forecasting | ai-service/src/app/api/routes/forecasting.py:386-425 | Nhận yêu cầu dự báo/tồn kho |

### 2.2 Nhận xét kiến trúc

Recommendation và forecasting có cả đường chạy online từ snapshot/backend lẫn artifact offline. Chatbot có hai nhánh cần phân biệt:

1. Nhánh thông tin vận hành như menu, giá, món còn bán: đọc qua OperationalDataClient.
2. Nhánh retrieval/RAG và công cụ recommendation: dùng retriever hoặc một service recommendation cục bộ khác.

Vì vậy, không nên kết luận chatbot dùng cùng một recommendation pipeline chỉ từ tên endpoint. recommendation_tool.py gọi ChatRecommendationService, còn endpoint recommendation chính gọi RecommendationService.

## 3. Danh sách thuật toán/mô hình thực sự có trong source

| Module | Thuật toán/mô hình có bằng chứng trong code | Có tự huấn luyện không? |
|---|---|---|
| Chatbot | Regex/rule intent, BM25, fuzzy matching bằng SequenceMatcher, embedding E5, cosine similarity, heuristic rerank, extractive answer, LLM OpenAI-compatible tùy cấu hình | Embedding/LLM dùng model đã có; index có thể build, không thấy fine-tune |
| Recommendation | TF-IDF n-gram, cosine content similarity, item-item CF, popularity, recency/preference weighting, hybrid score, artifact ALS và BPR | ALS/BPR có code fit offline; serving chủ yếu đọc artifact hoặc tính heuristic |
| Forecasting | Seasonal Naive, WeekdayMean, lag/rolling features, Random Forest, HistGradientBoosting, rolling-origin evaluation, MAE/RMSE/WAPE | Tree model có fit/evaluate trong pipeline; XGBoost file tồn tại nhưng không nằm trong candidate chạy mặc định |
| Inventory | Recipe × forecast, safety stock, reorder point, days of cover, order-up-to quantity | Đây là policy/formula nghiệp vụ, không phải model học máy |

## 4. Chatbot, RAG và truy hồi thông tin

### 4.1 Phân loại intent bằng luật

Code và nhiệm vụ:

- Enum và nhóm intent nằm tại ai-service/src/app/chat/intent.py:15-90.
- Pipeline regex chính nằm tại intent.py:135-475.
- Intent kết hợp được xử lý tại intent.py:490-511.
- Quyền truy cập loại tài liệu theo intent nằm tại intent.py:514-521.

Code nhận câu hỏi, chuẩn hóa text, kiểm tra các mẫu từ khóa/regex và trả về IntentDecision gồm intent, confidence và entity liên quan. Đây là bộ phân loại quyết định luồng xử lý tiếp theo; nó không phải neural classifier.

PDF trang 9-15 mô tả rule-based intent detection, nhóm câu hỏi, confidence/threshold và cách dùng intent để giới hạn nguồn dữ liệu. Vì vậy nguyên lý khớp lý thuyết. Confidence trong source là giá trị heuristic theo nhánh luật, không phải xác suất được học; không được gọi là softmax classifier.

| Nội dung | Lý thuyết trong PDF | Code hiện tại | Đánh giá |
|---|---|---|---|
| Thuật toán | Rule/keyword/regex intent, có confidence và route theo intent | classify_intent() và classify_compound_intents() | Khớp lý thuyết |
| Biến đầu vào | Câu hỏi người dùng, từ khóa, mẫu câu | text đã normalize và các regex tại intent.py:135-475 | Đối chiếu đúng vai trò |
| Cách tính | Match luật, chọn intent phù hợp, có ngưỡng/ưu tiên | Các nhánh điều kiện và score heuristic | Có điều chỉnh triển khai |
| Kết quả | Intent + confidence + entity/nhóm tài liệu được phép | IntentDecision tại intent.py:85-90 | Khớp contract |

Không có công thức số duy nhất trong PDF cho confidence của từng rule. Do đó không được suy diễn đây là mô hình xác suất.

### 4.2 BM25

Công thức trong PDF trang 7 và trang 10-11:

BM25(q,D) = sum over t in q of IDF(t) times
[f(t,D)(k1+1) / (f(t,D)+k1(1-b+b|D|/avgdl))]

IDF(t) = ln((N-n_t+0.5)/(n_t+0.5)+1)

Trong đó f(t,D) là số lần term xuất hiện trong tài liệu, |D| là độ dài tài liệu, avgdl là độ dài trung bình, N là số tài liệu, n_t là số tài liệu chứa term. k1 điều chỉnh độ bão hòa của term frequency, b điều chỉnh ảnh hưởng độ dài tài liệu.

Code:

- Index/chunk/search hit: ai-service/src/app/chat/retriever.py:125-142.
- Lexical index: retriever.py:521-532.
- BM25: retriever.py:534-560, dùng k1=1.5, b=0.75.
- Lexical/fuzzy search và merge candidate: retriever.py:562-592.

Code tính BM25 theo tài liệu/chunk, sau đó chuẩn hóa lexical score theo score lớn nhất và nhân thêm coverage. Vì thế:

| Nội dung | Lý thuyết trong PDF | Code hiện tại | Đánh giá |
|---|---|---|---|
| Thuật toán | BM25 với TF, IDF, độ dài tài liệu | _bm25_scores() tại retriever.py:534-560 | Khớp công thức chính |
| k1, b | Tham số điều chỉnh saturation/length | k1=1.5, b=0.75 | Khớp cách dùng chuẩn |
| Query/document | Term trong câu hỏi và chunk tài liệu | index lexical của retriever | Khớp |
| Điểm trả về | BM25 score | score đã normalize và có coverage | Có điều chỉnh triển khai |

Ví dụ: nếu một term có f=2, k1=1.5, b=.75, tài liệu dài bằng độ dài trung bình thì phần phân số là:

5 / 3.5 = 1.429

Sau đó code còn nhân IDF và bước normalize/coverage; con số cuối cùng có thể khác 1.429.

### 4.3 Fuzzy matching

PDF trang 7 trình bày khoảng cách Levenshtein và ratio:

ratio(a,b) = 1 - d(a,b) / max(|a|,|b|)

Source tại ai-service/src/app/chat/retriever.py:562-592 dùng difflib.SequenceMatcher, với ngưỡng fuzzy khoảng 0.82. SequenceMatcher dựa trên matching blocks/Ratcliff-Obershelp; dạng khái quát có thể biểu diễn là 2M/(|a|+|b|), không phải Levenshtein ratio.

Đánh giá: khác với công thức PDF, nhưng cùng mục đích. Code không triển khai edit distance Levenshtein theo đúng công thức PDF; code dùng thư viện chuẩn có sẵn.

### 4.4 Embedding và cosine similarity

PDF trang 5 và 9-12 biểu diễn text bằng vector và dùng:

cos(A,B) = (A dot B) / (||A|| ||B||)

Cosine đo hướng hai vector, không trực tiếp đo độ dài.

Code:

- Model embedding và hằng số: ai-service/src/app/chat/retriever.py:40-44.
- Khởi tạo/build index và fallback embedding: retriever.py:796-867.
- Dense score trong search: retriever.py:1014-1034; code chuẩn hóa embedding rồi dùng tích vô hướng.

Khi vector đã L2-normalize, A dot B chính là cosine. Code không có bước train embedding; model E5 là model có sẵn.

| Thành phần | Công thức/ý nghĩa PDF | Ánh xạ code | Đánh giá |
|---|---|---|---|
| Vector tài liệu | v_d | embedding của chunk/index | Khớp |
| Vector query | v_q | embedding câu hỏi | Khớp |
| Similarity | cosine | dot product sau normalize | Khớp về toán học |
| Huấn luyện | Có thể dùng model embedding pretrained | load model, không fine-tune | Chỉ sử dụng thư viện/model có sẵn |

Ví dụ: với q=(1,0) và d=(0.8,0.6), cả hai đã chuẩn hóa thì cosine là 0.8. Nếu vector d chưa chuẩn hóa, phải chia thêm cho ||d||; source xử lý bằng normalize trước khi dot.

### 4.5 Hybrid retrieval và rerank

Công thức PDF trang 10-13 mô tả hybrid:

s(q,d) = w × lexicalNorm(q,d) + (1-w) × denseNorm(q,d)

với ví dụ w=0.30, tức dense có trọng số 0.70. PDF cũng mô tả rerank bằng cross-encoder ở giai đoạn sau.

Code search nằm tại retriever.py:869-1107:

- Nếu lexical chưa đủ tin cậy, code bổ sung dense candidates (1014-1029).
- Dense score là dot product của embedding đã normalize (1032-1034).
- Code chọn score bằng np.maximum(lexical_scores,dense_scores) (1043-1047), không dùng weighted sum 0.30/0.70 của PDF.
- Sau đó có candidate pool/browse floor (1055-1085) và heuristic rerank (1087-1107).
- Công thức heuristic rerank tại retriever.py:748-794:

rankScore = 0.55 base + 0.22 qa + 0.10 exact + 0.08 heading + 0.05 synonym

| Nội dung | Lý thuyết trong PDF | Code hiện tại | Đánh giá |
|---|---|---|---|
| Kết hợp lexical/dense | Weighted sum với w=.30 | maximum(lexical,dense) sau khi bổ sung dense | Khác với lý thuyết PDF |
| Rerank | Cross-encoder/reranker học sâu | Công thức heuristic dựa trên base, QA, exact, heading, synonym | Khác với lý thuyết; không tự train |
| Candidate pool | Lọc top candidates rồi rerank | Có candidate pool và browse floor | Có điều chỉnh triển khai |

Đây là phát hiện quan trọng: không nên ghi trong báo cáo bảo vệ rằng source hiện tại đang dùng đúng hybrid weighted-sum hoặc cross-encoder nếu chưa thay code.

### 4.6 Live catalog, grounding và sinh câu trả lời

Live data:

- Parse sản phẩm: ai-service/src/app/chat/live_data.py:87-138.
- Tạo query catalog: live_data.py:182-215.
- Format catalog: live_data.py:218-312.
- HTTP client và parse envelope products/items/data: live_data.py:340-388.
- DATA_API_BASE_URL và path mặc định: ai-service/src/app/core/config.py:44-86.

Đối với câu hỏi menu/giá/trạng thái bán, pipeline có nhánh live catalog tại ai-service/src/app/chat/rag.py:1397-1432. Đây là dữ liệu vận hành, không phải kết quả embedding cũ. Retriever/RAG cho tài liệu được thực hiện ở rag.py:1448-1567.

Response builder và kiểm tra giá nằm tại ai-service/src/app/chat/response.py:526-813. Code ưu tiên bằng chứng live/retrieved, kiểm tra claim có giá và có fallback extractive. Đây tương ứng với grounded response của PDF trang 13-15, nhưng score groundedness/threshold cụ thể là logic triển khai, không phải một công thức duy nhất trong PDF.

LLM:

- Extractive fallback: ai-service/src/app/chat/llm.py:17-27.
- OpenAI-compatible client: llm.py:30-155, gọi /chat/completions.
- Tool-call wrapper: llm.py:158-213.
- Chọn implementation: llm.py:216-236.

LLM là model bên ngoài/đã có sẵn; source không huấn luyện model ngôn ngữ.

### 4.7 Hai đường recommendation trong chatbot

Tool schema nằm ở ai-service/src/app/chat/recommendation_tool.py:16-35, và gọi tại recommendation_tool.py:47-63. Service được tạo tại ai-service/src/app/recommendation/chat_service.py:168-175, dùng DemoRecommendationRepository; personalized local fallback ở chat_service.py:177-241 và singleton ở 248-259.

Điều này khác với endpoint recommendation chính:

- Câu hỏi menu có thể đi live qua OperationalDataClient.
- Tool recommendation của chatbot có thể dùng artifact/CSV cục bộ.
- Không được dùng kết quả của chatbot recommendation tool để khẳng định endpoint recommendation chính đã dùng đủ catalog live.

## 5. Recommendation

### 5.1 Chuẩn hóa dữ liệu và TF-IDF

Code:

- Chuẩn hóa product/interactions: ai-service/src/app/recommendation/preprocessing/preprocessing.py:277-397.
- TF-IDF vectorizer: ai-service/src/app/recommendation/features/features.py:39-123.
- Vectorizer dùng lowercase, ngram_range=(1,2), max_features=5000.
- User-item matrix: features.py:130-207, pivot theo quantity sum.

PDF trang 16-18 mô tả biểu diễn nội dung bằng TF-IDF, dùng unigram/bigram và cosine giữa vector món.

Với term t trong document d, cách hiểu chuẩn của TF-IDF là:

tfidf(t,d) = tf(t,d) × idf(t),   idf(t) = log(N/df(t))

PDF cũng cho cosine như ở phần chatbot.

| Nội dung | Lý thuyết trong PDF | Code hiện tại | Đánh giá |
|---|---|---|---|
| Đầu vào | Tên, mô tả, category/metadata món | trường content sau preprocessing | Khớp vai trò |
| TF-IDF | Term frequency × inverse document frequency | TfidfVectorizer tại features.py:39-123 | Khớp; thư viện thực hiện phép tính |
| N-gram | Có thể dùng unigram/bigram | (1,2) | Khớp |
| Giới hạn vocab | Giảm kích thước vector | max_features=5000 | Có điều chỉnh triển khai |
| Similarity | Cosine giữa item vectors | content similarity trong service | Khớp nguyên lý |

Code không tự viết toàn bộ TF-IDF; đây là sử dụng thư viện scikit-learn, nên khi trình bày cần nói rõ thuật toán được thư viện triển khai.

### 5.2 Content-based scoring

ai-service/src/app/recommendation/service/recommendation_service.py:128-149 tạo/đọc content similarity; điểm content theo lịch sử nằm tại 239-254. Product hợp lệ được lọc ở 184-194, normalize max ở 197-206.

Quy trình:

1. Lấy snapshot sản phẩm và interactions.
2. Lọc sản phẩm active/available/content hợp lệ.
3. Dùng TF-IDF/similarity của các món người dùng đã tương tác.
4. Cộng điểm sang các món tương tự, rồi normalize để đưa về thang điểm phục vụ.

Nếu vector món người dùng thích là A=(1,0) và ứng viên B=(0.8,0.6), điểm cosine là 0.8; code có thể tiếp tục cộng trọng số lịch sử và normalize nên output không nhất thiết bằng 0.8.

### 5.3 Item-item collaborative filtering

Lý thuyết PDF trang 18-19:

sim(i,j) = cosine(v_i,v_j)

CF(u,i) = sum over j in I_u of w_(u,j) sim(i,j) divided by sum over j in I_u of w_(u,j)

Trong đó I_u là các item user đã tương tác, w là trọng số preference.

Code:

- User-item matrix: features.py:130-207.
- CF online: recommendation_service.py:256-287.
- CF chỉ bật khi lịch sử đủ dài (điều kiện history tối thiểu khoảng 3 item).

Code tính tổng contribution từ item lịch sử và similarity. Trong serving hiện tại không có mẫu số weighted-average như công thức PDF; sau đó điểm được normalize bằng max. Đây là cùng nguyên lý nhưng có điều chỉnh/khác ở cách scale.

| Biến lý thuyết | Ánh xạ source |
|---|---|
| u | user_id trong request/snapshot |
| i | candidate product |
| j | product đã nằm trong history |
| sim(i,j) | content/item similarity đã tính |
| w_(u,j) | preference weight trong history_preference |
| CF(u,i) | điểm cộng trong recommendation_service.py:256-287 |

Ví dụ: nếu user có j1,j2, weights 2,1, similarities ứng viên lần lượt 0.8,0.2, công thức PDF cho (2×.8+1×.2)/(2+1)=0.6. Code tạo tổng 1.8 trước bước normalize; do đó thứ hạng có thể tương tự nhưng trị số tuyệt đối khác.

### 5.4 Preference weight và recency

Lý thuyết PDF trang 19-20:

w = (q + 0.7o + 0.1) × recency × r

recency = 0.5^(ageDays/60)

q là quantity được cap, o là số order được cap; rating factor có thể là 1.25 cho rating cao, 1.0 trung tính, 0.55 thấp.

Code tại recommendation_service.py:208-237 lấy quantity/order, tính log quantity/order, recency, rating factor và cộng vào history preference. Có điều chỉnh giảm ảnh hưởng của quantity lớn bằng log1p, cùng các giới hạn an toàn.

Đánh giá: khớp ý tưởng recency + quantity + order + rating, có điều chỉnh triển khai; không khớp từng con số công thức PDF.

Ví dụ so sánh, với q=3, o=2, tuổi 30 ngày, rating tốt r=1.25:

- PDF: (3+0.7×2+0.1)×0.5^(30/60)×1.25 ≈ 3.98.
- Code dùng log/điều chỉnh quantity và order nên có thể xấp xỉ 1.99 theo các giá trị hiện tại.

Không được so sánh hai con số như cùng một calibration; chúng dùng cùng tín hiệu nhưng scale khác.

### 5.5 Popularity và cold-start

PDF trang 20-21: popularity là tổng quantity trong khoảng 30 ngày, có fallback all-time; cold-start có thể dùng popular/trending/content.

Code:

- recommendation_service.py:289-300 tính popularity.
- recommendation_service.py:347-374 xử lý trending.
- Trường hợp không có lịch sử xử lý tại recommendation_service.py:399-420.

Đánh giá: khớp nguyên lý, với window/fallback là điều chỉnh vận hành. Popularity không suy ra sở thích cá nhân; nó là baseline/nguồn ứng viên cho cold-start.

### 5.6 Hybrid recommendation

Công thức PDF trang 21-22:

S = w_c C_hat + w_cf CF_hat + w_p P_hat
với w_c + w_cf + w_p = 1.

Các band PDF:

| Số lượng history | w_c | w_cf | w_p |
|---:|---:|---:|---:|
| <3 | .70 | .00 | .30 |
| 3-<8 | .55 | .25 | .20 |
| >=8 | .45 | .45 | .10 |

Code personalized chính ở recommendation_service.py:399-513; weights tại 450-455, tổng hợp score tại 488-495. Artifact được ưu tiên tại 406-414; trường hợp không history dùng trending/popularity tại 415-420.

Đánh giá: khớp công thức và các band trọng số PDF. Khác biệt thực tế là cách mỗi thành phần được normalize: source dùng max normalization tại 197-206, không phải lúc nào cũng là min-max như nhiều mô tả lý thuyết. Vì vậy trọng số khớp nhưng ý nghĩa tuyệt đối của C_hat, CF_hat, P_hat phụ thuộc implementation.

### 5.7 Offline ALS và BPR

ALS: ai-service/src/app/recommendation/models/offline.py:218 trở đi có ImplicitALSModel; phần fit dùng preference implicit p=1[r>0], confidence c=1+alpha*r, alternating least squares và L2 regularization.

PDF trang 22 mô tả:

p_ui = 1[r_ui > 0],   c_ui = 1 + alpha r_ui

và tối ưu weighted squared error với regularization:

min over x,y of sum over u,i c_ui(p_ui - x_u^T y_i)^2 + lambda(||x_u||^2 + ||y_i||^2)

Đánh giá: khớp lý thuyết; có implementation custom/offline. Đây là model có code fit, không chỉ gọi thư viện black-box. Serving đọc model/artifact nếu bundle đã được train.

BPR: offline.py:295 trở đi có BPRModel, sampling positive/negative pair và tối ưu pairwise ranking. PDF trang 22-23 nêu:

max over Theta of sum over (u,i,j) log sigma(s(u,i)-s(u,j)) - lambda||Theta||^2

Đánh giá: khớp lý thuyết; có implementation offline. BPR tối ưu thứ tự positive cao hơn negative, không tối ưu trực tiếp rating tuyệt đối.

Pipeline artifact/evaluation nằm tại ai-service/src/app/recommendation/training/pipeline.py:30-47, 88-186, 358-457. Config chạy script tại ai-service/scripts/train_recommendation.py:19-64.

## 6. Forecasting

### 6.1 Dữ liệu đầu vào và điều kiện lọc

Snapshot và repository:

- Snapshot schema: ai-service/src/app/forecasting/repository.py:25-38.
- Chuẩn hóa snapshot live, branch và coverage: repository.py:143-255.
- Load operational data: repository.py:312-382.
- Chuẩn hóa orders: ai-service/src/app/forecasting/preprocessing.py:42-93.
- Chuẩn hóa order items: preprocessing.py:96-144.
- Recipe: preprocessing.py:147-178.
- Inventory: preprocessing.py:181-221.

Luồng lọc order trong service nằm tại ai-service/src/app/forecasting/service.py:132-148. Code loại/giữ theo status, payment và điều kiện dữ liệu theo schema hiện có; khi thiếu cột status trong dữ liệu demo thì preprocessing có nhánh mặc định tại preprocessing.py:63-66. Vì vậy khi bảo vệ phải phân biệt dữ liệu thật có trạng thái với dữ liệu demo thiếu cột: không được nói mọi order demo đều đã được kiểm chứng COMPLETED + PAID nếu snapshot không mang đủ trường.

PDF trang 24-26 nhấn mạnh data cleaning, loại đơn hủy/không hợp lệ, chống leakage và chỉ dùng dữ liệu sẵn có tại thời điểm dự báo. Ý tưởng lọc và kiểm soát dữ liệu khớp; việc tên/status cụ thể phụ thuộc contract source.

### 6.2 Revenue time series

Doanh thu được xây dựng tại ai-service/src/app/forecasting/service.py:150-208. Về khái niệm:

- Mỗi ngày tạo giá trị y_t từ order hợp lệ.
- Các ngày không có order cần được biểu diễn rõ, không tự hiểu là missing ngẫu nhiên.
- Branch và khoảng thời gian được giữ trong snapshot/service.

PDF trang 26-28 mô tả revenue forecasting và phân biệt nó với inventory demand. Source đang có đường revenue forecast; không thể gọi đây là trực tiếp dự báo số lượng nguyên liệu nếu chưa đi qua recipe và inventory pipeline.

### 6.3 Baseline: Seasonal Naive và WeekdayMean

Candidate factories nằm tại ai-service/src/app/forecasting/evaluation.py:57-63. Model baseline nằm trong ai-service/src/app/forecasting/models/baseline.py:

- SeasonalNaive khoảng dòng 17-22.
- WeekdayMean khoảng dòng 24-31.
- HistGradientBoosting khoảng dòng 10-15.

PDF trang 26-27 nêu hai baseline quan trọng:

Seasonal Naive:

y_hat(t) = y(t-7)

WeekdayMean:

y_hat(t) = mean{y_s: weekday(s)=weekday(t), s thuộc cửa sổ lịch sử}

Source dùng seasonal period 7 cho dữ liệu theo ngày và WeekdayMean trên cửa sổ nhiều tuần, có điều kiện tối thiểu số mẫu. Đây là khớp lý thuyết. Baseline có ý nghĩa vì model phức tạp chỉ đáng dùng nếu thắng baseline trên cùng cách chia thời gian.

Ví dụ: nếu doanh thu ngày thứ Hai của tuần trước là 1,200, SeasonalNaive dự báo thứ Hai tuần này là 1,200. Nếu tám thứ Hai gần nhất là 1,000, 1,100, ..., trung bình là 1,080 thì WeekdayMean trả 1,080, miễn đủ mẫu.

### 6.4 Feature engineering: lag và rolling

Feature list nằm tại ai-service/src/app/forecasting/features.py:4-38. Code tạo lag và rolling rồi shift để không sử dụng giá trị tương lai.

Các biến thường có ý nghĩa:

- lag_1: doanh thu ngày trước.
- lag_7: doanh thu cùng thứ tuần trước.
- rolling mean/std: thống kê cửa sổ lịch sử.
- weekday/calendar: tín hiệu chu kỳ tuần.
- future features: biến đã biết trước cho horizon.

PDF trang 25-27 nêu lag/rolling và cảnh báo leakage. Source shift rolling feature trước khi đưa vào model, nên khớp nguyên tắc. Đây là điều chỉnh triển khai cần giải thích: việc shift làm feature tại thời điểm t chỉ nhìn thấy dữ liệu trước t.

### 6.5 Tree models

Candidate evaluate/fit:

- Factory và metric: ai-service/src/app/forecasting/evaluation.py:57-102.
- Recursive prediction: evaluation.py:105-128.
- Random Forest: ai-service/src/app/forecasting/models/random_forest.py:4-14.
- HistGradientBoosting: forecasting/models/baseline.py:10-15.
- XGBoost file tồn tại tại forecasting/models/xgboost.py:2-10, nhưng không nằm trong TREE_FACTORIES mặc định ở evaluation.py:57-63; do đó không được khẳng định là model đang chạy trong candidate mặc định.

Random Forest là trung bình của nhiều cây:

f_hat(x) = (1/B) sum_b T_b(x)

PDF trang 27 mô tả ensemble/tree và Gradient Boosting theo residual:

F_m(x) = F_(m-1)(x) + eta h_m(x)

Code dùng scikit-learn estimator đã có, fit trong evaluation.py:94-102. Đây là khớp loại mô hình và cách dùng, nhưng chi tiết splitting/regularization do thư viện đảm nhiệm. Không có bằng chứng source tự code thuật toán cây từ đầu.

### 6.6 Rolling-origin evaluation

Code ở ai-service/src/app/forecasting/evaluation.py:143-229 thực hiện các fold theo thời gian: train trên quá khứ, đánh giá trên đoạn kế tiếp, sau đó mở rộng cửa sổ.

PDF trang 27-28 gọi đây là rolling-origin/backtesting và khuyến cáo không random shuffle time series. Đánh giá: khớp lý thuyết. Quy trình này phản ánh production tốt hơn random train/test split.

### 6.7 Metric

Metric implementation nằm tại forecasting/evaluation.py:66-85. Các metric gồm:

- MAE = mean(|y_i - y_hat_i|)
- RMSE = sqrt(mean((y_i-y_hat_i)^2))
- WAPE = sum(|y_i-y_hat_i|) / sum(|y_i|), khi mẫu số hợp lệ.

PDF trang 27-28 nêu cùng nhóm metric. Đánh giá: khớp lý thuyết, với các guard xử lý mẫu số bằng 0 là điều chỉnh triển khai an toàn.

Forecast/artifact service:

- fit/evaluate/artifact: forecasting/service.py:210-294.
- forecast: service.py:336-392.
- Cache/đọc artifact: service.py:738-809.
- API contract: forecasting/schemas.py:434-557.
- Script train: ai-service/scripts/train_forecasting.py:46-110.

### 6.8 Forecast demand theo product và inventory policy

Product forecast và demand rows nằm tại ai-service/src/app/forecasting/service.py:394-473. Inventory pipeline nằm tại service.py:525-735.

PDF trang 24-25 phân biệt:

- Forecast revenue: dự báo tiền/doanh thu.
- Forecast demand: dự báo số lượng sản phẩm/nguyên liệu.
- Recipe: chuyển sản phẩm bán ra thành nhu cầu nguyên liệu.

Code hiện thực hóa dạng:

demand_ingredient(t) = sum_p forecast_quantity_p(t) × recipe_quantity(p, ingredient)

Nếu có tồn kho khả dụng:

available = on_hand - reserved

và các policy được tính trong service.py:624-680 cùng ai-service/src/app/forecasting/inventory_policy.py:

Safety stock, dạng service-level:

SS = z × sigma_demand × sqrt(lead_time)

Reorder point:

ROP = mean_demand × lead_time + SS

Order-up-to:

Q = max(0, target_stock - available)

Days of cover:

daysCover = available / dailyDemand, nếu dailyDemand > 0.

Đây là các công thức lý thuyết inventory được PDF trình bày ở trang 24-25 và code có các hàm tương ứng. Đánh giá: khớp nguyên lý, có điều chỉnh triển khai vì service còn fallback theo mức độ đầy đủ của history, recipe, lead time và inventory.

Cần lưu ý:

- Nếu không có đủ lịch sử, source có thể dùng daily mean/fallback.
- Nếu daily demand bằng 0, days of cover có thể là null thay vì vô cùng.
- Inventory snapshot hiện tại cần có đúng các trường inbound/reserved theo contract; không được suy diễn rằng mọi nguồn hàng đã được đưa vào công thức nếu không có field.
- Đây là policy quyết định đặt hàng, không phải mô hình ML.

### 6.9 Bảng đối chiếu Forecasting

| Nội dung | Lý thuyết trong PDF | Code hiện tại | Đánh giá |
|---|---|---|---|
| Dữ liệu | Time series theo ngày, làm sạch, không leakage | preprocessing + service filter | Khớp nguyên tắc; status phụ thuộc snapshot |
| Seasonal Naive | y(t-7) | baseline.py, candidate factory | Khớp |
| WeekdayMean | Trung bình cùng weekday trong cửa sổ | baseline.py, có min sample | Khớp, có guard |
| Lag/rolling | Feature lịch sử, phải shift | features.py:4-38 | Khớp |
| Random Forest | Trung bình nhiều cây | random_forest.py + sklearn | Khớp loại mô hình; dùng thư viện |
| Gradient Boosting | Cộng dần residual | HistGradientBoosting của sklearn | Khớp ở cấp mô hình; chi tiết do thư viện |
| Validation | Rolling origin | evaluation.py:143-229 | Khớp |
| Metric | MAE/RMSE/WAPE | evaluation.py:66-85 | Khớp |
| Inventory | Recipe, SS, ROP, Q, coverage | service.py:525-735; inventory_policy.py | Khớp nguyên lý, có fallback |

## 7. Bảng tổng hợp theo yêu cầu

| Thuật toán | Công thức/nguyên lý PDF | File/function code | Kết luận |
|---|---|---|---|
| Rule intent | Luật, keyword, confidence, route theo intent | intent.py:135-521 | Khớp; confidence heuristic |
| BM25 | TF/IDF và length normalization | retriever.py:534-560 | Khớp công thức chính; normalize thêm |
| Fuzzy | Levenshtein ratio | retriever.py:562-592 | Khác công thức: dùng SequenceMatcher |
| Cosine | (A dot B)/(norm A norm B) | retriever.py:1014-1034; recommendation service | Khớp |
| Hybrid RAG | weighted lexical+dense, w=.30 | retriever.py:1043-1047 | Khác: dùng maximum |
| Rerank | Cross-encoder | retriever.py:748-794 | Khác: heuristic weighted score |
| TF-IDF recommendation | TF-IDF + item cosine | features.py:39-123 | Khớp; sklearn làm phép tính |
| Item-item CF | weighted similarity average | recommendation_service.py:256-287 | Khớp nguyên lý; thiếu denominator PDF và scale khác |
| Preference | quantity/order/recency/rating | recommendation_service.py:208-237 | Khớp ý tưởng; log1p và calibration khác |
| Popularity | tổng quantity theo cửa sổ | recommendation_service.py:289-300 | Khớp |
| Hybrid recommendation | weighted content/CF/popularity | recommendation_service.py:399-513 | Khớp weights; normalize triển khai khác |
| ALS | implicit preference/confidence + L2 | models/offline.py:218 trở đi | Khớp, fit offline |
| BPR | pairwise log-sigmoid ranking | models/offline.py:295 trở đi | Khớp, fit offline |
| Seasonal Naive | y(t-7) | forecasting/models/baseline.py | Khớp |
| WeekdayMean | mean theo weekday | forecasting/models/baseline.py | Khớp |
| Tree ensemble | RF/boosting | forecasting/models/random_forest.py; baseline.py | Khớp loại model; dùng sklearn |
| Rolling-origin | train quá khứ, test tương lai | forecasting/evaluation.py:143-229 | Khớp |
| Inventory policy | SS/ROP/Q/coverage | forecasting/service.py; inventory_policy.py | Khớp nguyên lý, không phải ML |

## 8. Quy trình end-to-end để giải thích khi bảo vệ

### 8.1 Một câu hỏi menu

1. Request vào route chat.
2. ChatService gọi intent classifier.
3. Intent menu/product chọn nhánh live data.
4. OperationalDataClient gọi catalog endpoint với query/branch hiện hành.
5. Response parser chuẩn hóa envelope sản phẩm.
6. RAG/response builder kiểm tra grounding, giá và trạng thái.
7. Nếu có LLM, LLM diễn đạt lại context; nếu không, extractive fallback trả dữ liệu đã có bằng chứng.

Điểm cần nhớ: dữ liệu menu live là nhánh vận hành, còn BM25/embedding là nhánh tài liệu; hai nhánh có thể cùng xuất hiện trong một câu hỏi nhưng không đồng nghĩa nhau.

### 8.2 Một lượt recommendation

1. Route xác định mode và user.
2. Repository lấy snapshot product/interactions hoặc artifact.
3. Preprocessing lọc sản phẩm được bán và chuẩn hóa interaction.
4. Tạo lịch sử preference có recency/quantity/order/rating.
5. Tính content score từ TF-IDF/cosine.
6. Nếu đủ history, tính item-item CF.
7. Tính popularity/trending.
8. Chọn trọng số hybrid theo độ dài history; hoặc dùng artifact đã train.
9. Loại món không hợp lệ/đã mua tùy mode, sort theo score, trả top_k và metadata.

Personalized có thể đề xuất món chưa mua; reorder mới dùng lịch sử mua làm tập xét chính. Đây là hai semantics khác nhau.

### 8.3 Một lượt forecasting

1. Repository lấy snapshot theo branch/horizon.
2. Preprocessing lọc order và chuẩn hóa item/recipe/inventory.
3. Gộp revenue/demand theo ngày.
4. Tạo lag/rolling/calendar features không leakage.
5. Backtest bằng rolling origin với baseline và tree candidates.
6. Chọn model theo metric đã cấu hình.
7. Forecast horizon tương lai.
8. Nếu gọi inventory, nhân forecast product với recipe, trừ stock/reserved rồi áp dụng SS/ROP/Q.

## 9. Ví dụ minh họa tổng hợp

### 9.1 Recommendation hybrid

Giả sử sau normalize:

- content C_hat = 0.80
- CF_hat = 0.60
- popularity P_hat = 0.30
- user có 5 item history, nên weights PDF/code là .55,.25,.20.

Khi đó:

S = .55×.80 + .25×.60 + .20×.30
  = .44 + .15 + .06
  = .65

Nếu code không dùng cùng normalization hoặc dùng artifact trước heuristic, điểm thực tế có thể không bằng .65. Công thức này dùng để giải thích ý tưởng trọng số; cần đọc metadata/output để biết nhánh nào đã chạy.

### 9.2 BM25

Giả sử N=100, term xuất hiện trong n_t=10 tài liệu:

IDF = ln((100-10+0.5)/(10+0.5)+1)
    = ln(9.619...)
    ≈ 2.264

Với f=2, tài liệu dài trung bình, k1=1.5, b=.75, term contribution xấp xỉ 2.264 × 1.429 = 3.235. Code có thể giảm/tăng điểm sau normalize và coverage.

### 9.3 Forecast và reorder point

Giả sử daily demand trung bình 20 đơn vị, lead time 3 ngày, độ lệch chuẩn demand 4, service-level z=1.65:

SS = 1.65 × 4 × sqrt(3) ≈ 11.43

ROP = 20 × 3 + 11.43 ≈ 71.43

Nếu available=50 và target stock=ROP, quantity đặt bù là:

Q = max(0, 71.43 - 50) ≈ 21.43

Code có thể round theo unit/định dạng response; nếu thiếu history hoặc recipe thì fallback policy có thể cho kết quả khác.

## 10. Kiểm tra đã chạy trong môi trường hiện tại

### 10.1 Test chatbot và recommendation

Đã chạy:

~~~text
cd ai-service
python -m pytest -q tests/chat tests/recommendation
~~~

Kết quả thực tế: 211 tests passed, exit code 0.

Số test collect được:

- Chat: 195.
- Recommendation: 16.
- Tổng: 211.

Các test này kiểm tra contract/logic của hai module; đây không phải benchmark chất lượng production trên dữ liệu thật.

### 10.2 Toàn bộ test suite

Đã chạy python -m pytest -q tests.

Kết quả thực tế: 237 passed, 7 failed; cả 7 lỗi nằm ở tests/forecasting/test_forecasting.py và liên quan inventory/HTTP contract:

- test_inventory_uses_variant_recipe_and_available_stock
- test_inventory_uses_rop_when_lead_time_and_history_are_available
- test_inventory_horizon_keeps_old_fields_and_uses_daily_mean
- test_inventory_zero_daily_demand_has_null_days_of_cover
- test_inventory_history_is_sample_std_over_latest_56_days
- test_unit_mismatch_is_not_silently_zeroed
- test_http_contract_for_all_endpoints

Log có cảnh báo demo forecasting artifact bị bỏ qua do ForecastArtifactError.

Điều này không làm mất kết luận lý thuyết, nhưng có nghĩa là forecasting/inventory chưa đạt trạng thái test xanh toàn bộ. Cần sửa hoặc điều tra riêng trước khi dùng kết quả đó làm bằng chứng production.

### 10.3 Artifact metric hiện có

Các file metric có sẵn trong repository:

- ai-service/evaluation/latest_metrics.json: 320 cases; intent macro-F1=1, retrieval recall=1, groundedness=1, task success=1; latency p50/p95 cũng được lưu.
- ai-service/evaluation/recommendation_offline_metrics.json: selected model là hybrid_bpr_l0.70_c0.20_p0.10, selection metric NDCG@5; status filter ghi no_status_column_available.
- ai-service/evaluation/forecasting_metrics.json: selected model là WeekdayMean8Weeks, selection metric MAE.

Đây là metric artifact đã có, không phải benchmark được chạy lại trong lần lập báo cáo này. Khi trình bày nên nói metric lưu trong repository, không nói là kết quả kiểm thử mới.

## 11. Những điểm cần nắm khi giảng viên hỏi

### Hỏi: Hệ thống có tự huấn luyện embedding/LLM không?

Trả lời: Không thấy fine-tune embedding hoặc LLM trong source. Retriever load embedding model có sẵn; LLM gọi endpoint OpenAI-compatible hoặc dùng extractive fallback. Recommendation ALS/BPR và forecasting tree có fit offline trong pipeline, nhưng runtime chủ yếu đọc artifact hoặc dùng model đã fit.

### Hỏi: Cosine được dùng ở đâu?

Trả lời: Chatbot dùng cosine cho dense embedding sau L2 normalization, tại retriever.py:1014-1034. Recommendation dùng cosine cho item content similarity sau TF-IDF. Công thức là dot product chia tích norm.

### Hỏi: BM25 có đúng PDF không?

Trả lời: Công thức BM25 chính, k1=1.5 và b=.75 khớp. Sau đó code normalize score và nhân coverage, nên score cuối không còn là raw BM25 thuần.

### Hỏi: Fuzzy có phải Levenshtein không?

Trả lời: Không. PDF trình bày Levenshtein ratio nhưng code dùng difflib.SequenceMatcher ở retriever.py:562-592. Hai phương pháp cùng xử lý lỗi chính tả gần đúng nhưng công thức khác.

### Hỏi: Hybrid RAG có phải weighted sum như PDF không?

Trả lời: Không hoàn toàn. PDF nêu 0.30 lexical + 0.70 dense, còn code hiện tại bổ sung dense khi cần và dùng maximum lexical/dense ở retriever.py:1043-1047, sau đó heuristic rerank. Đây là điểm khác phải khai báo trung thực.

### Hỏi: Recommendation có phải collaborative filtering không?

Trả lời: Có item-item CF trong recommendation_service.py:256-287, nhưng personalized là hybrid gồm content, CF và popularity. Không nên gọi toàn bộ recommendation chỉ là CF.

### Hỏi: Vì sao có ALS và BPR?

Trả lời: Đây là hai model implicit offline trong recommendation/models/offline.py, phù hợp với PDF: ALS tối ưu reconstruction có confidence/regularization; BPR tối ưu thứ tự positive-negative. Serving có thể ưu tiên artifact đã train.

### Hỏi: Forecasting kiểm tra chất lượng thế nào?

Trả lời: Dùng rolling-origin, giữ thứ tự thời gian, so sánh baseline với tree candidates bằng MAE/RMSE/WAPE. Không random shuffle vì sẽ leakage.

### Hỏi: Forecast doanh thu có phải forecast nguyên liệu không?

Trả lời: Không trực tiếp. Revenue là time series tiền. Inventory demand cần forecast quantity, recipe để chuyển product thành ingredient, rồi áp dụng stock/lead-time policy.

### Hỏi: Personalized có được đề xuất món user chưa mua không?

Trả lời: Có thể. Personalized tìm item tương tự/popular/trending và không đồng nghĩa reorder. Reorder mới tập trung món trong history. Đây là khác biệt nghiệp vụ, không phải lỗi lý thuyết.

## 12. Kết luận phân loại

### Khớp lý thuyết

- Cosine similarity.
- BM25 core formula.
- TF-IDF content recommendation.
- Item-item CF về nguyên lý.
- Recency/popularity/cold-start về nguyên lý.
- Hybrid recommendation weights.
- Implicit ALS và BPR offline.
- Seasonal Naive, WeekdayMean.
- Lag/rolling với chống leakage.
- Tree forecasting ở cấp mô hình.
- Rolling-origin và MAE/RMSE/WAPE.
- Safety stock/ROP/order-up-to ở cấp policy.

### Có điều chỉnh khi triển khai thực tế

- BM25 có normalize và coverage.
- Preference dùng log1p/capping thay cho đúng scale công thức PDF.
- CF dùng tổng contribution và max normalization, không giữ nguyên denominator.
- Hybrid score dùng normalization theo code/artifact.
- Forecast có fallback khi thiếu history/recipe/inventory.
- Live catalog, cache, branch và response envelope là phần vận hành ngoài công thức học thuật.

### Khác với lý thuyết PDF

- Fuzzy code dùng SequenceMatcher thay Levenshtein.
- Hybrid RAG dùng maximum lexical/dense thay weighted sum.
- Rerank code là heuristic thay cross-encoder.

### Không tìm thấy công thức tương ứng trong PDF

- Chi tiết regex ưu tiên giữa các intent.
- Công thức confidence cụ thể của từng rule.
- Exact heuristic rank score 0.55/0.22/0.10/0.08/0.05.
- Cấu trúc cache/singleton, live data envelope và các guard HTTP.
- Toàn bộ chi tiết fallback/demo repository.

### Chỉ sử dụng thư viện/model có sẵn

- TfidfVectorizer và estimator tree của scikit-learn.
- Embedding model E5/pretrained.
- difflib.SequenceMatcher.
- LLM OpenAI-compatible.
- Source có code fit riêng cho ALS/BPR offline, nhưng không có bằng chứng tự huấn luyện embedding/LLM.

Tóm lại, source hiện tại bám khá sát phần công thức nền tảng trong PDF ở Recommendation và Forecasting. Các khác biệt lớn nhất nằm ở fuzzy matching, hybrid RAG và heuristic rerank. Khi bảo vệ, nên trình bày rõ ba lớp: (1) công thức học thuật trong PDF, (2) điều chỉnh để chạy production, (3) artifact/thư viện được dùng thay vì tự train toàn bộ mô hình.


