import type { OnboardingStatus } from "./seller-onboarding";

export const MARKET_ROUTES = {
  home: "/",
  categories: "/categories",
  services: "/categories/services",
  products: "/products",
  transport: "/transport",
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

  const shop: NavSection = {
    id: "shop",
    heading: "Shop",
    links: [
      {
        key: "categories",
        label: "Browse Categories",
        href: MARKET_ROUTES.categories,
      },
      {
        key: "products",
        label: "Buy Products",
        href: MARKET_ROUTES.products,
      },
      {
        key: "services",
        label: "Find a Service",
        href: MARKET_ROUTES.services,
      },
    ],
  };

  const sell: NavSection = {
    id: "sell",
    heading: "Sell and Promote",
    links: [
      {
        key: "sell",
        label: "Sell on CITYMarket",
        href: sellHref,
        tone: "primary",
      },
      {
        key: "post-ad",
        label: "Post an Advertisement",
        href: MARKET_ROUTES.advertisementNew,
      },
      {
        key: "advertisements",
        label: "Advertisements & Flyers",
        href: MARKET_ROUTES.advertisements,
      },
    ],
  };

  const transport: NavSection = {
    id: "transport",
    heading: "Transport",
    links: [
      {
        key: "transport",
        label: "Transport Services",
        href: MARKET_ROUTES.transport,
      },
    ],
  };

  const accountLinks: NavLinkItem[] = authenticated
    ? [
        {
          key: "account",
          label: "My Account",
          href: MARKET_ROUTES.account,
        },
        {
          key: "orders",
          label: "My Orders",
          href: MARKET_ROUTES.accountOrders,
        },
        {
          key: "favourites",
          label: "My Favourites",
          href: MARKET_ROUTES.accountFavourites,
        },
        ...(isSeller
          ? [
              {
                key: "listings",
                label: "My Listings",
                href: MARKET_ROUTES.accountListings,
              },
            ]
          : []),
      ]
    : [
        {
          key: "login",
          label: "Login",
          href: MARKET_ROUTES.login,
        },
        {
          key: "register",
          label: "Register",
          href: MARKET_ROUTES.register,
        },
      ];

  const account: NavSection = {
    id: "account",
    heading: "Account",
    links: accountLinks,
  };

  return {
    sellHref,
    sections: [shop, sell, transport, account],
    account: {
      authenticated,
      isSeller,
      email: input.user?.email ?? "",
      displayName: input.user?.displayName ?? "",
    },
  };
}
