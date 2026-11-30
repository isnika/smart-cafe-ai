import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { FloatingChatBox } from "@/features/chat/components/FloatingChatBox";
import { CustomerFooter } from "./CustomerFooter";

function ScrollToTop() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  }, [pathname, search]);

  return null;
}

/** Keeps one chat widget mounted throughout the customer ordering flow. */
export function CustomerChatLayout() {
  return (
    <>
      <ScrollToTop />
      <Outlet />
      <CustomerFooter />
      <FloatingChatBox />
    </>
  );
}
