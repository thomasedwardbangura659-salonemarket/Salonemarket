import type { Metadata } from "next";
import LegalDocument, {
  type LegalSection,
} from "@/components/legal/LegalDocument";
import {
  POLICY_EFFECTIVE_LABEL,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@/lib/policies";

export const metadata: Metadata = {
  title: "Privacy Policy — CTMarket",
  description:
    "How CTMarket collects, uses, shares and protects personal information.",
};

const sections: LegalSection[] = [
  {
    heading: "Information collected",
    blocks: [
      {
        type: "p",
        text: "CTMarket collects only the information it needs to run the marketplace, connect buyers with sellers, keep the community safe and meet its legal obligations. The information we collect depends on how you use CTMarket.",
      },
      { type: "subheading", text: "Account and profile information" },
      {
        type: "list",
        items: [
          "Your full name, email address, phone number, password (handled securely by our authentication provider, not stored by us in readable form), account type and location (district, town or community).",
          "Your profile preferences and the details you choose to add, such as your contact information.",
        ],
      },
      { type: "subheading", text: "Seller information" },
      {
        type: "list",
        items: [
          "Your store or business name, legal name, business category, business address, description, location and contact phone / WhatsApp number.",
          "Seller verification photographs and details you submit so we can confirm your identity or business (kept private, as explained below).",
          "Listings, product photographs, prices, stock and advertisement or flyer content you create.",
        ],
      },
      { type: "subheading", text: "Buyer and order information" },
      {
        type: "list",
        items: [
          "Cart contents stored on your device, devices and favourites linked to your account.",
          "Orders placed through CTMarket checkout: products, quantities, prices, total, your contact name, delivery district, locality, delivery address, delivery instructions, order notes and order status.",
          "Messages, complaints and support requests you send to us.",
          "Delivery details or order notes you enter when preparing a WhatsApp order enquiry.",
        ],
      },
      { type: "subheading", text: "Policy acceptance records" },
      {
        type: "list",
        items: [
          "If you are signed in: your user ID, the Terms & Conditions version, Privacy Policy version, policy revision, acceptance status and acceptance timestamp.",
          "If you are a visitor: a secure random token stored in a cookie on your device, and a hashed version of that token stored by us with the policy versions and acceptance timestamp. We do not store your name or email for visitor acceptance.",
        ],
      },
      { type: "subheading", text: "Technical information" },
      {
        type: "list",
        items: [
          "Basic technical data needed to operate and secure the website, such as IP address, browser type, device information and server logs.",
          "Cookies needed for sign-in sessions and for remembering visitor policy acceptance.",
        ],
      },
    ],
  },
  {
    heading: "Why collected",
    blocks: [
      {
        type: "p",
        text: "We collect and use personal information for the following purposes:",
      },
      {
        type: "list",
        items: [
          "To create and manage your account, sign you in securely and keep your profile up to date.",
          "To operate the marketplace: display listings and product photographs, manage favourites, carts and orders, and allow buyers and sellers to communicate.",
          "To let buyers contact the right seller by phone or WhatsApp about the products they selected.",
          "To review sellers and verify their identity and business details so buyers can trade with more confidence.",
          "To prevent fraud, abuse, prohibited listings and other harmful activity, and to moderate the marketplace.",
          "To provide customer support, handle complaints and resolve disputes.",
          "To record that you have reviewed and accepted the current Terms & Conditions and Privacy Policy, and to ask for renewed acceptance when the policies are updated.",
          "To meet legal, tax, accounting and regulatory obligations, and to respond to lawful requests from competent authorities.",
          "To improve the reliability, safety and usability of CTMarket.",
        ],
      },
      {
        type: "p",
        text: "We do not sell your personal information to third parties.",
      },
    ],
  },
  {
    heading: "How account information is used",
    blocks: [
      {
        type: "p",
        text: "Your account information is used to run your CTMarket account and the features you choose to use. For example, your name may appear on your listings or orders, your email address is used for sign-in, verification and service messages, and your location helps show relevant listings and delivery options.",
      },
      {
        type: "p",
        text: "When you place an order through CTMarket, the seller can see the order details, your contact name and the delivery information you provided so they can fulfil the order. CTMarket administrators can access order and account records where needed for support, moderation, fraud prevention or legal compliance. Access is limited to people and systems that need it for these purposes.",
      },
      {
        type: "p",
        text: "We may combine information you provide with records of your activity on CTMarket (such as orders and listings) to keep the service safe and accurate. We do not use your information for unrelated purposes without a lawful basis.",
      },
    ],
  },
  {
    heading: "How seller contact information is shared with customers",
    blocks: [
      {
        type: "p",
        text: "Sellers add a contact phone number to their seller profile. This number is shown to customers as the seller's contact / WhatsApp number so buyers can call the seller or send a WhatsApp order enquiry about the seller's products. Because this is an important part of how the marketplace works, the number is not private from customers: it is shared with buyers who view the seller's listings or prepare an order enquiry.",
      },
      {
        type: "p",
        text: "When you use WhatsApp Direct Ordering, CTMarket includes the selected seller's store name and WhatsApp number in the order summary shown to you, and opens WhatsApp addressed to that number. CTMarket never redirects you to a different seller's number. The number is formatted in international format (for example, +232 for Sierra Leone) so WhatsApp can recognise it.",
      },
      {
        type: "p",
        text: "Other seller information, such as your legal name, verification documents and verification photographs, is not displayed publicly and is not shared with buyers. Sellers can update their contact number at any time in their seller profile; keeping it accurate helps avoid missed enquiries.",
      },
    ],
  },
  {
    heading: "How WhatsApp communication works",
    blocks: [
      {
        type: "p",
        text: "WhatsApp Direct Ordering prepares an order enquiry on your device and opens WhatsApp (the app or WhatsApp Web) with a pre-filled message addressed to the seller's number. You decide whether to send the message, and you can edit it first.",
      },
      {
        type: "list",
        items: [
          "The pre-filled message may include your name (if available in your account or entered by you), product names, quantities, prices, item totals, delivery location and instructions (if you entered them), the total and currency, and publicly accessible links to product images.",
          "CTMarket does not send the message for you, does not receive a copy of it and does not store your WhatsApp conversations. The message is transmitted and stored by WhatsApp under WhatsApp's own terms and privacy policy.",
          "Opening WhatsApp does not place an order or process a payment through CTMarket. CTMarket does not record a WhatsApp enquiry as an order.",
          "Information you type into the message is shared with the seller. Only include what you are comfortable sharing, and never send passwords, one-time codes, bank details or other sensitive credentials through WhatsApp.",
          "If you use the separate share action on your device to share product images, your device's operating system and the receiving app handle the sharing.",
        ],
      },
    ],
  },
  {
    heading: "How product photographs are displayed",
    blocks: [
      {
        type: "p",
        text: "Product photographs uploaded by sellers are stored in a public product-photo area of our storage service and are displayed publicly on the relevant listing so buyers can see what is being offered. They can be viewed by anyone with the link to the listing or image.",
      },
      {
        type: "p",
        text: "Public product photographs may be included as image links in a WhatsApp order enquiry so the seller can see which product the buyer is asking about. On supported devices, a buyer may also choose to share those images using the device's native sharing options; WhatsApp click-to-chat does not automatically attach multiple image files.",
      },
      {
        type: "p",
        text: "Do not upload photographs of identity documents, bank details, personal documents or other sensitive information as product photographs, because product photographs are public. If you remove a photograph or listing, it will no longer be displayed on CTMarket, though copies may remain in backups or caches for a limited period.",
      },
    ],
  },
  {
    heading: "How seller verification photographs are protected",
    blocks: [
      {
        type: "p",
        text: "To keep the marketplace safe, we may ask sellers to provide verification photographs (for example, a photograph of an identity document or business document) and related details. These are stored in a private storage area, not in the public product-photo area.",
      },
      {
        type: "list",
        items: [
          "Verification photographs are accessible only to the seller who uploaded them and to authorised CTMarket administrators for verification, moderation and legal compliance.",
          "They are protected by access rules enforced by the database and storage service, so other users and the public cannot browse or read them.",
          "Verification photographs are never published as product photographs, never shown publicly on listings, and never included in WhatsApp order summaries, image links or sharing features.",
          "We keep verification records only as long as needed for verification, safety and legal purposes.",
        ],
      },
    ],
  },
  {
    heading: "How customer order and delivery information is handled",
    blocks: [
      {
        type: "p",
        text: "When you place an order through CTMarket, we collect the products, quantities, prices and total, together with the contact name, delivery district, locality, delivery address, delivery instructions and any order note you provide. This information is used to create and track your order and is shared with the seller so they can fulfil it and contact you about delivery or collection.",
      },
      {
        type: "p",
        text: "When you prepare a WhatsApp order, the delivery location and delivery instructions you entered are placed into the pre-filled WhatsApp message. They are only shared with the seller if you choose to send that message. CTMarket does not create an order record from a WhatsApp message.",
      },
      {
        type: "p",
        text: "Order information is visible to the buyer who placed the order, the seller fulfilling it and authorised CTMarket administrators. We may use order records to handle complaints, returns, disputes, fraud investigations and legal obligations. Please do not include sensitive information in delivery instructions or order notes that is not needed for delivery.",
      },
    ],
  },
  {
    heading: "Data storage and security",
    blocks: [
      {
        type: "p",
        text: "CTMarket uses reputable cloud infrastructure, including Supabase (database, authentication and file storage) and Vercel (website hosting), to store and process information. We use safeguards appropriate to the sensitivity of the information, including:",
      },
      {
        type: "list",
        items: [
          "Encrypted connections (HTTPS) between your browser and CTMarket.",
          "Row-level security rules in the database so users can only read and change records they are permitted to access.",
          "Server-side validation and controlled server functions for sensitive actions, such as recording policy acceptance and retrieving seller contact details.",
          "Access controls that limit administrative access to authorised personnel.",
          "Hashed storage of visitor acceptance tokens and separation of private verification files from public product files.",
        ],
      },
      {
        type: "p",
        text: "No method of storing or transmitting information is completely secure. While we work to protect personal information, we cannot guarantee absolute security. If you believe your account or information has been compromised, contact us promptly through our contact page. We review our practices as the marketplace develops and as applicable law evolves, and we do not claim certification or verified legal compliance beyond what we can actually demonstrate.",
      },
    ],
  },
  {
    heading: "Third-party services",
    blocks: [
      {
        type: "p",
        text: "CTMarket relies on third-party services to operate. These may include Supabase (database, authentication and storage), Vercel (hosting and delivery), email delivery providers used for account verification and notifications, WhatsApp (provided by Meta) for messaging, and mapping providers for location features. These providers process information under their own terms and privacy policies.",
      },
      {
        type: "p",
        text: "When you leave CTMarket by opening WhatsApp or following a link to another website, the information you share there is governed by that service's privacy policy. We encourage you to review those policies. We are not responsible for the privacy practices of external services, to the extent permitted by applicable law.",
      },
    ],
  },
  {
    heading: "Data retention",
    blocks: [
      {
        type: "p",
        text: "We keep personal information only for as long as we need it for the purposes described in this policy, or as required or permitted by law.",
      },
      {
        type: "list",
        items: [
          "Account and profile information is kept while your account is active and for a reasonable period afterwards where needed for legal, fraud-prevention, dispute or backup purposes.",
          "Order records are kept as needed to fulfil orders, handle complaints and disputes, and meet legal, tax and accounting obligations.",
          "Listings, product photographs and advertisements are kept while published and for a limited period afterwards in backups.",
          "Seller verification records are kept while needed for verification, safety and legal compliance, and then deleted or anonymised.",
          "Policy acceptance records are kept so we can show which policy version you accepted and when; visitor acceptance tokens may expire and be removed after a reasonable period.",
          "Server logs and technical data are kept for a limited period for security and troubleshooting.",
        ],
      },
      {
        type: "p",
        text: "When information is no longer needed, we delete it or anonymise it. Some information may remain in backups for a limited period until the backup is rotated, and some records may need to be kept where the law requires it.",
      },
    ],
  },
  {
    heading: "User requests concerning personal information",
    blocks: [
      {
        type: "p",
        text: "You can ask us about, and exercise your rights over, the personal information we hold about you in line with applicable Sierra Leonean law. Depending on the circumstances, this may include asking for a copy of your information, correcting information that is inaccurate, updating your profile, closing your account, deleting information that is no longer needed, or objecting to certain uses.",
      },
      {
        type: "p",
        text: "You can update much of your information directly in your account settings and seller profile. For other requests, contact us through our [contact page](/contact). We may need to verify your identity before acting on a request, and we will explain if we cannot meet a request and why (for example, where we must keep certain records by law).",
      },
      {
        type: "p",
        text: "If you withdraw consent for an optional use of information, some features may no longer work, but this does not affect uses that do not rely on consent or that are required by law. If you are unhappy with how we have handled your information, you can raise a complaint with us and, where applicable law provides, with a competent authority.",
      },
    ],
  },
  {
    heading: "Contact and complaints",
    blocks: [
      {
        type: "p",
        text: "CTMarket's official support email address, telephone number and office address are not published yet. To avoid misleading you with placeholder details, the official way to reach us about privacy questions or complaints is through the [contact page](/contact) on this website, or through the account tools available when you sign in.",
      },
      {
        type: "p",
        text: "When you contact us about privacy, please include your account email (if you have one), a clear description of your request or concern, and any information that helps us identify the relevant records. We will review your request fairly and respond within a reasonable time.",
      },
      {
        type: "p",
        text: "You may also raise a concern with any competent authority under applicable Sierra Leonean law. This policy will be reviewed as CTMarket develops and as the law evolves, and any updated version will be published with a new version number and effective date.",
      },
    ],
  },
];

export default function PrivacyPage() {
  return (
    <LegalDocument
      eyebrow="Legal"
      title="Privacy Policy"
      version={PRIVACY_VERSION}
      effectiveLabel={POLICY_EFFECTIVE_LABEL}
      intro="This Privacy Policy explains what personal information CTMarket collects, why we collect it, how it is used and shared, and the choices and protections available to you. It is written in plain English for people using CTMarket in Sierra Leone."
      sections={sections}
      crossLink={{
        label: `Read the Terms & Conditions (Version ${TERMS_VERSION})`,
        href: "/terms",
      }}
    />
  );
}
