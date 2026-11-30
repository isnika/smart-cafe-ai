import { Coffee, MessageCircle } from "lucide-react";

const locations = [
  "68 Nguyễn Huệ, P. Bến Nghé, Quận 1, TP. HCM",
  "Tầng trệt Landmark 81, 720A Điện Biên Phủ, P. 22, Bình Thạnh, TP. HCM",
  "12 Hàng Bạc, P. Hàng Bạc, Hoàn Kiếm, Hà Nội",
];

const partners = ["Grab", "Shopee", "VNPay", "MoMo"];
const paymentMethods = ["Tiền mặt", "Ngân hàng", "Visa", "Thẻ"];
const policies = ["Chính sách bảo mật", "Điều khoản sử dụng", "Chính sách thanh toán", "Chính sách đổi trả"];

function FacebookMark() {
  return <svg viewBox="0 0 24 24" className="size-4 fill-current" aria-hidden="true"><path d="M13.5 21v-8h2.75l.4-3h-3.15V8.08c0-.87.24-1.46 1.5-1.46h1.78V3.94c-.31-.04-1.37-.14-2.6-.14-2.57 0-4.33 1.57-4.33 4.45V10H7v3h2.85v8h3.65Z" /></svg>;
}

function InstagramMark() {
  return <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current" strokeWidth="1.8" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><circle cx="12" cy="12" r="3.75" /><circle cx="17.4" cy="6.7" r="1" className="fill-current stroke-none" /></svg>;
}

export function CustomerFooter() {
  return (
    <footer className="customer-footer">
      <div className="customer-footer__inner">
        <section className="customer-footer__brand" aria-labelledby="footer-brand-title">
          <div className="flex items-center gap-2">
            <span className="grid size-9 place-items-center rounded-lg bg-primary-600 text-white">
              <Coffee className="size-5" aria-hidden />
            </span>
            <h2 id="footer-brand-title" className="font-heading text-h3 text-gray-900">Smart Cafe</h2>
          </div>
          <p className="mt-3 max-w-xs text-body text-gray-600">
            Cà phê ngon, đặt món nhanh và trải nghiệm tiện lợi tại mọi cửa hàng.
          </p>
          <a className="customer-footer__hotline" href="tel:02838221199">
            Hotline: 028 3822 1199
          </a>
          <div className="customer-footer__socials" aria-label="Mạng xã hội">
            <a href="https://www.facebook.com" target="_blank" rel="noreferrer" aria-label="Facebook">
              <FacebookMark />
            </a>
            <a href="https://www.instagram.com" target="_blank" rel="noreferrer" aria-label="Instagram">
              <InstagramMark />
            </a>
            <a href="https://zalo.me" target="_blank" rel="noreferrer" aria-label="Zalo" className="customer-footer__zalo">
              <MessageCircle className="size-4" aria-hidden />
              <span>Zalo</span>
            </a>
          </div>
        </section>

        <section aria-labelledby="footer-locations-title">
          <h2 id="footer-locations-title" className="customer-footer__title">Địa chỉ quán</h2>
          <ul className="customer-footer__list">
            {locations.map((location) => <li key={location}>{location}</li>)}
          </ul>
        </section>

        <section aria-labelledby="footer-partners-title">
          <h2 id="footer-partners-title" className="customer-footer__title">Đối tác</h2>
          <div className="customer-footer__tags">
            {partners.map((partner) => <span key={partner}>{partner}</span>)}
          </div>

          <h2 className="customer-footer__title customer-footer__title--spaced">Thanh toán</h2>
          <div className="customer-footer__tags">
            {paymentMethods.map((method) => <span key={method}>{method}</span>)}
          </div>
        </section>

        <section aria-labelledby="footer-policies-title">
          <h2 id="footer-policies-title" className="customer-footer__title">Chính sách</h2>
          <ul className="customer-footer__policy-list">
            {policies.map((policy) => <li key={policy}>{policy}</li>)}
          </ul>
        </section>
      </div>
      <div className="customer-footer__bottom">
        <span>© {new Date().getFullYear()} Smart Cafe</span>
        <span>Phục vụ tận tâm, mỗi ngày.</span>
      </div>
    </footer>
  );
}
