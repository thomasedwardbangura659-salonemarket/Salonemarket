import type { OnboardingStatus } from "./seller-onboarding";

export const MARKET_ROUTES = {
  home: "/",
  categories: "/categories",
  services: "/categories/services",
  products: "/products",
  transport: "/transport",
  tickets: "/tickets",
  advertisements: "/advertisements",
  advertisementNew: "/advertisements/new",
  sell: "/sell",
  sellOnboarding: "/sell#seller-profile",
  cart: "/cart",
  login: "/login",
  register: "/register",
  account: "/account",
  accountOrders: "/account/orders",
  accountFavourites: "/account/favourites",
  accountListings: "/account/my-listings",
  sellerProfile: "/account/seller",
  sellerDashboard: "/account/seller/dashboard",
} as const;

export type NavTone = "default" | "primary";

export type NavLinkItem = {
  key: string;
  label: string;
  href: string;
  tone?: NavTone;
};

export type NavSectionId = "shop" | "sell" | "transport" | "account";

export type NavSection = {
  id: NavSectionId;
  heading: string;
  links: NavLinkItem[];
};

export type HeaderAccountState = {
  authenticated: boolean;
  isSeller: boolean;
  email: string;
  displayName: string;
};

export type HeaderNavModel = {
  sellHref: string;
  sections: NavSection[];
  account: HeaderAccountState;
};

export function resolveSellDestination(
  authenticated: boolean,
  sellerStatus: OnboardingStatus | null
): string {
  if (!authenticated) return MARKET_ROUTES.sell;
  if (sellerStatus === null) return MARKET_ROUTES.sellOnboarding;
  if (sellerStatus === "approved" || sellerStatus === "incomplete") {
    return MARKET_ROUTES.sellerDashboard;
  }
  return MARKET_ROUTES.sellerProfile;
}

export function buildHeaderNavModel(input: {
  user: { displayName: string; email: string } | null;
  sellerStatus: OnboardingStatus | null;
}): HeaderNavModel {
  const authenticated = input.user !== null;
  const sellerStatus = input.sellerStatus;
  const isSeller = authenticated && sellerStatus !== null;
  const sellHref = resolveSellDestination(authenticated, sellerStatus);

  const menu: NavSection = {
    id: "sell",
    heading: "MENU",
    links: [
      {
        key: "seller-login",
        label: "SELLERS LOGIN",
        href: MARKET_ROUTES.login,
        tone: "primary",
      },
      {
        key: "seller-register",
        label: "CREATE SELLER ACCOUNT",
        href: "/register?type=seller",
      },
      {
        key: "post-ad",
        label: "POST AN ADVERTISEMENT",
        href: MARKET_ROUTES.advertisementNew,
      },
      {
        key: "create-unique-ticket",
        label: "CREATE UNIQUE TICKET",
        href: MARKET_ROUTES.tickets,
      },
      {
        key: "transport",
        label: "TRANSPORT",
        href: MARKET_ROUTES.transport,
      },
    ],
  };
  const account: NavSection = {
    id: "account",
    heading: "BUYER ACCOUNT",
    links: authenticated
      ? [
          {
            key: "my-account",
            label: "MY ACCOUNT",
            href: MARKET_ROUTES.account,
          },
        ]
      : [
          {
            key: "buyer-login",
            label: "LOGIN",
            href: MARKET_ROUTES.login,
          },
          {
            key: "buyer-register",
            label: "CREATE ACCOUNT",
            href: MARKET_ROUTES.register,
          },
        ],
  };

  return {
    sellHref,
    sections: [menu, account],
    account: {
      authenticated,
      isSeller,
      email: input.user?.email ?? "",
      displayName: input.user?.displayName ?? "",
    },
  };
}
