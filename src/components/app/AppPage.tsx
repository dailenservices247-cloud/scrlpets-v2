import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AppHeader } from "./AppHeader";
import { BottomNav } from "./BottomNav";
import { Footer } from "./Footer";
import { SideNav } from "./SideNav";
import { RightRail } from "./RightRail";
import { NotificationAnnouncer } from "@/components/notifications/NotificationAnnouncer";
import { MobileBridgeBootstrap } from "@/components/mobile/MobileBridgeBootstrap";
import { getSessionUser } from "@/lib/auth/session";
import { getUnreadCount } from "@/lib/notifications/queries";
import { getUnreadConversationCount } from "@/lib/messaging/queries";
import { getCartItemCount } from "@/lib/cart/queries";

// F7: responsive web shell. Desktop (lg+) = left SideNav + centered readable
// content column (or expanded wide shell for /market, /watch, /settings, /brand-os);
// mobile/tablet = full-width column + fixed BottomNav.
export async function AppPage({
  children,
  header,
  showBottomNav = true,
  wide = false,
}: {
  children: ReactNode;
  /** Extra row inside the app header, under the wordmark. Feed uses it for the composer prompt. */
  header?: ReactNode;
  showBottomNav?: boolean;
  /** Expands the desktop container for multi-column & operational surfaces (e.g. /market, /watch, /settings, /admin). */
  wide?: boolean;
}) {
  // Only read for the chrome that displays it — a full-screen task pays nothing.
  const user = showBottomNav ? await getSessionUser() : null;
  const [unreadCount, unreadMessages, cartCount] = await Promise.all([
    user ? getUnreadCount() : 0,
    user ? getUnreadConversationCount(user.id) : 0,
    user ? getCartItemCount() : 0,
  ]);
  return (
    <div
      className={cn(
        "lg:mx-auto lg:flex lg:justify-center lg:gap-3 min-[1280px]:gap-5 min-[1440px]:gap-7 lg:w-full lg:px-2 min-[1280px]:px-4",
        wide ? "lg:max-w-7xl" : "max-w-[1440px] xl:max-w-[1536px] 2xl:max-w-[1680px]",
      )}
    >
      {showBottomNav && (
        <SideNav
          unreadCount={unreadCount}
          unreadMessages={unreadMessages}
          cartCount={cartCount}
        />
      )}
      {/* Header, content and footer stack in one column so the header is a
          sibling of <main> — a <header> nested inside main is not a banner
          landmark, and `app-shell` stays scoped to the page's own content. */}
      <div
        className={cn(
          "app-surface flex min-h-dvh w-full min-w-0 flex-col",
          wide ? "lg:flex-1" : "lg:flex-1 lg:max-w-[720px]",
        )}
      >
        {showBottomNav && (
          <AppHeader
            signedIn={Boolean(user)}
            unreadCount={unreadCount}
            cartCount={cartCount}
          >
            {header}
          </AppHeader>
        )}
        <main
          id="main-content"
          tabIndex={-1}
          className={"w-full flex-1 outline-none " + (showBottomNav ? "" : "pb-6")}
          data-testid="app-shell"
        >
          {children}
        </main>
        {/* Clears the fixed BottomNav itself, which is why main no longer carries pb-24. */}
        {showBottomNav && <Footer />}
      </div>
      {showBottomNav && !wide && <RightRail />}
      {/* Lives in the shell, not on /notifications. Announcing new mail only on
          the page where you can already see it is the one place it is useless.
          It seeds its own baseline from the first poll, so no server read is
          added to every page render. */}
      {showBottomNav && <NotificationAnnouncer />}
      {showBottomNav && <MobileBridgeBootstrap signedIn={Boolean(user)} />}
      {showBottomNav && <BottomNav unreadMessages={unreadMessages} />}
    </div>
  );
}
