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
  title: "Terms & Conditions — CTMarket",
  description:
    "The Terms & Conditions for using CTMarket, Sierra Leone's online marketplace.",
};

const sections: LegalSection[] = [
  {
    heading: "Introduction",
    blocks: [
      {
        type: "p",
        text: "Welcome to CTMarket. CTMarket is an online marketplace that helps people across Sierra Leone discover products and services, and helps sellers reach buyers. These Terms & Conditions (the \"Terms\") set out the rules for using the CTMarket website, its features and its services (together, \"CTMarket\", \"we\", \"us\" or \"our\").",
      },
      {
        type: "p",
        text: "CTMarket is a platform that connects buyers and sellers. Unless we clearly say otherwise, CTMarket is not the seller of items listed on the marketplace and does not own, inspect or take possession of listed items. Sellers are responsible for their own listings, products and transactions.",
      },
      {
        type: "p",
        text: "By accessing or using CTMarket, you agree to these Terms and to our Privacy Policy. If you do not agree, please do not use the marketplace features. Please read these Terms together with our Privacy Policy, which explains how we handle personal information.",
      },
      {
        type: "p",
        text: "These Terms are written in plain English for use in Sierra Leone and are intended to operate alongside the laws that protect consumers, buyers, sellers and personal information in Sierra Leone. Nothing in these Terms removes rights or protections that cannot lawfully be removed.",
      },
    ],
  },
  {
    heading: "Eligibility and accounts",
    blocks: [
      {
        type: "p",
        text: "You must be at least 18 years old, or have the legal capacity and any necessary permission to enter into a contract under the laws of Sierra Leone, to create an account or use the marketplace. If you use CTMarket on behalf of a business, you confirm that you are authorised to act for that business.",
      },
      { type: "subheading", text: "Your account" },
      {
        type: "list",
        items: [
          "Provide accurate, current and complete information when you register or update your profile, and keep it up to date.",
          "You are responsible for keeping your login details secure. Do not share your password, one-time codes or sign-in links with anyone.",
          "You are responsible for activity carried out through your account. Tell us promptly through our contact page if you believe your account has been used without your permission.",
          "Do not create accounts to impersonate another person, to evade a suspension, or to mislead buyers, sellers or CTMarket.",
          "We may verify your email address, phone number or seller details where needed to keep the marketplace safe. We may decline, restrict or close accounts where these Terms are not followed or where we reasonably suspect fraud or risk.",
        ],
      },
      {
        type: "p",
        text: "Before using protected marketplace features, you must review and accept the current Terms & Conditions and Privacy Policy. We record the version you accepted, the date and time of acceptance, and the account or device it relates to.",
      },
    ],
  },
  {
    heading: "Seller responsibilities",
    blocks: [
      {
        type: "p",
        text: "If you sell, advertise or offer products or services on CTMarket, you are responsible for your listings, your business and your dealings with buyers. You agree to:",
      },
      {
        type: "list",
        items: [
          "Create accurate, honest and complete listings, including a clear description, the price in Sierra Leonean New Leones (SLE), the condition, the location and any important limitations or delivery details.",
          "Upload photographs of the actual product or service you are offering, or images you have the right to use. Do not use images that are misleading or that you do not have permission to publish.",
          "Keep prices, stock availability and listing status up to date, and remove or update listings that are no longer available.",
          "Respond to buyer enquiries and confirm orders honestly, including availability, delivery arrangements and the final amount payable.",
          "Provide a valid contact phone number that you use for WhatsApp order enquiries, and keep it up to date in your seller profile. By adding a number to your seller profile, you agree that buyers may use it to call you or contact you on WhatsApp about products.",
          "Provide the verification information we request so we can confirm your identity and business details. Verification information is handled as described in our Privacy Policy.",
          "Comply with all laws that apply to your business in Sierra Leone, including consumer protection, tax, licensing, product safety, food, health and advertising rules.",
          "Only list items and services that are lawful, safe and permitted on CTMarket, and do not list prohibited items described in these Terms.",
        ],
      },
      {
        type: "p",
        text: "Sellers are solely responsible for the quality, safety, legality and delivery of the products and services they offer, and for resolving buyer questions, returns, refunds and complaints in line with applicable law and the terms they advertise.",
      },
    ],
  },
  {
    heading: "Buyer responsibilities",
    blocks: [
      {
        type: "p",
        text: "If you browse, order or buy through CTMarket, you agree to:",
      },
      {
        type: "list",
        items: [
          "Provide accurate contact and delivery information when you place an order or prepare a WhatsApp order enquiry.",
          "Read the listing carefully, including the description, condition, location, price and any delivery or collection terms, before you commit to a purchase.",
          "Check that you are contacting the seller you intend to buy from. When ordering on WhatsApp, check the seller name and WhatsApp number shown in the order summary before you send the message.",
          "Verify the seller's identity, product availability, payment details and delivery arrangements before making any payment outside the CTMarket payment system.",
          "Inspect products when you receive or collect them, and raise any problem with the seller promptly.",
          "Use CTMarket and WhatsApp lawfully and respectfully, and do not misuse another person's contact details or send spam, abuse or fraudulent enquiries.",
        ],
      },
      {
        type: "p",
        text: "Buyers are responsible for their own purchasing decisions and for payments they choose to make directly to sellers. Please see the Payments section below for important information about payments made outside CTMarket.",
      },
    ],
  },
  {
    heading: "WhatsApp Direct Ordering",
    blocks: [
      {
        type: "p",
        text: "CTMarket offers a WhatsApp Direct Ordering feature so that buyers can prepare and send an order enquiry directly to the seller of the products they selected. This is a convenience feature that helps you contact the seller; it is not a CTMarket checkout and does not itself create an order.",
      },
      { type: "subheading", text: "How it works" },
      {
        type: "list",
        ordered: true,
        items: [
          "You select products and quantities in your cart and choose \"Proceed on WhatsApp\".",
          "CTMarket prepares an order summary using the selected products, their prices, your cart quantities, your delivery details (if you entered them) and the WhatsApp contact number saved in the relevant seller's profile.",
          "Before WhatsApp opens, CTMarket shows you a summary confirming the seller's name, the seller's WhatsApp number, the products, quantities, prices, total and delivery details. The summary makes clear that you are contacting the seller directly and have not yet completed an order or payment through CTMarket.",
          "When you continue, your device or browser opens WhatsApp (the app or WhatsApp Web) with a pre-filled message addressed to the seller's number. You decide whether to send the message and you may edit it before sending.",
        ],
      },
      { type: "subheading", text: "Single-seller rule" },
      {
        type: "p",
        text: "A WhatsApp order enquiry can only include products from one seller. CTMarket does not combine products from different sellers into one WhatsApp conversation. If your cart contains products from more than one seller, you must complete your purchase or clear your current selection before preparing a WhatsApp order for another seller.",
      },
      { type: "subheading", text: "No order or payment is created by opening WhatsApp" },
      {
        type: "p",
        text: "Opening WhatsApp does not place an order, reserve stock, mark an order as paid or confirm a sale. CTMarket does not automatically deduct inventory or create a confirmed order merely because a WhatsApp message is opened or sent. An order through CTMarket is only recorded when you complete the CTMarket checkout flow. Any purchase discussed on WhatsApp is arranged directly between you and the seller, subject to the seller confirming product availability, delivery arrangements and the final amount payable.",
      },
      { type: "subheading", text: "Product images and links" },
      {
        type: "p",
        text: "Where public product photographs are available, the pre-filled message may include publicly accessible links to the product images. WhatsApp click-to-chat does not automatically attach multiple image files. On supported devices you may choose a separate share action to share product images using your device's sharing options. Private seller verification photographs and private storage files are never included in these messages or links.",
      },
      { type: "subheading", text: "Seller contact numbers" },
      {
        type: "p",
        text: "The WhatsApp number used is the contact number saved in the seller's CTMarket profile. We normalise Sierra Leone numbers to the international +232 format before creating the WhatsApp link. We do not guarantee that every phone number has an active WhatsApp account. If a seller has not added a valid number, CTMarket will show a friendly message and will not redirect you to another seller's number. Sellers should keep their contact number up to date.",
      },
      {
        type: "p",
        text: "WhatsApp is a separate service provided by Meta. Your use of WhatsApp is governed by WhatsApp's own terms and privacy policy. Never send passwords, one-time codes, bank details or other sensitive credentials through WhatsApp.",
      },
    ],
  },
  {
    heading: "Payments and financial responsibility",
    blocks: [
      {
        type: "p",
        text: "CTMarket does not process, receive, hold or guarantee payments made directly between buyers and sellers outside the CTMarket payment system. Any payment made directly to a seller through WhatsApp, mobile money, bank transfer, cash or another external payment method is an independent transaction between the buyer and seller. CTMarket is not responsible for losses arising from payments made outside its authorized payment system, including payments sent to incorrect accounts, fraudulent payment instructions, non-delivery or disputes arising from those independent transactions, to the extent permitted by applicable law. Customers are strongly advised to verify the seller's identity, product availability, payment details and delivery arrangements before making any external payment.",
      },
      {
        type: "p",
        text: "Nothing in this section removes or limits any liability that cannot be excluded or limited under applicable law, including the consumer protection laws of Sierra Leone. This section explains how external payments work today; it does not take away your statutory rights against a seller or any right you may have under applicable law.",
      },
      { type: "subheading", text: "Payments through CTMarket in the future" },
      {
        type: "p",
        text: "Where CTMarket checkout currently offers a payment method, such as pay on delivery, the terms shown for that method apply. If CTMarket introduces payment processing directly through its own payment system in the future, those payments will be handled under the terms displayed before you pay, and those terms will explain the protections, fees and refund process that apply. Until then, any payment made directly to a seller is an external payment and is not processed or protected by CTMarket.",
      },
      { type: "subheading", text: "Protecting yourself when paying" },
      {
        type: "list",
        items: [
          "Confirm the seller's identity and the product's availability before paying anything.",
          "Check payment details directly with the seller using a trusted channel, and be alert to anyone who asks you to send money urgently or to an unexpected account.",
          "Keep proof of payment and keep records of your conversations about the order.",
          "Report suspected fraud to the seller's payment provider, the relevant authorities and CTMarket through our contact page.",
        ],
      },
    ],
  },
  {
    heading: "Delivery and collection",
    blocks: [
      {
        type: "p",
        text: "Delivery and collection arrangements are agreed between the buyer and the seller. The seller is responsible for clearly explaining whether an item is available for delivery or collection, the delivery area, the expected timeframe, any delivery cost and who bears the risk during delivery.",
      },
      {
        type: "list",
        items: [
          "When you use CTMarket checkout, the delivery location and any delivery instructions you provide are shared with the seller so the order can be fulfilled.",
          "When you order on WhatsApp, any delivery location and instructions are included in the message you send to the seller only if you choose to send them.",
          "Inspect the product when it is delivered or collected. If something is missing, damaged or different from what was agreed, tell the seller promptly and keep any packaging or evidence.",
          "CTMarket does not itself transport goods or guarantee delivery times unless a specific CTMarket delivery service says so.",
        ],
      },
      {
        type: "p",
        text: "Risk in goods passes as agreed between buyer and seller and in accordance with applicable law. Your statutory rights as a consumer are not affected.",
      },
    ],
  },
  {
    heading: "Product returns, refunds and complaints",
    blocks: [
      {
        type: "p",
        text: "CTMarket does not impose a single universal refund policy on all sellers. Sellers should clearly explain their return, exchange and refund practices for their products, and must honour those practices as well as their obligations under applicable law.",
      },
      {
        type: "p",
        text: "Nothing in these Terms removes or replaces the rights you have under the consumer protection laws of Sierra Leone. If a product is faulty, not as described or not fit for its purpose, you may have rights against the seller under law, regardless of any policy the seller displays.",
      },
      { type: "subheading", text: "How to raise a complaint" },
      {
        type: "list",
        ordered: true,
        items: [
          "Contact the seller first, using the contact details they provided, and explain the problem with your order or product.",
          "If you cannot resolve the matter, contact CTMarket through our contact page. Where the order was placed through CTMarket, our team can review the order records and may help the parties communicate.",
          "If your payment was made through a mobile money provider, bank, card issuer or other payment service, you should also contact that provider promptly about any disputed or unauthorised transaction.",
          "Nothing in these Terms prevents you from reporting fraud or other unlawful conduct to the police or another competent authority, or from bringing a complaint before a court or consumer protection body.",
        ],
      },
      {
        type: "p",
        text: "CTMarket is not a party to independent transactions paid for outside its payment system and cannot guarantee that a seller or buyer will honour an arrangement. We may, however, take moderation action against accounts that repeatedly breach these Terms or act unfairly.",
      },
    ],
  },
  {
    heading: "Advertisements and flyers",
    blocks: [
      {
        type: "p",
        text: "CTMarket allows sellers, businesses and advertisers to publish advertisements, flyers and promoted content on the marketplace. If you post an advertisement or flyer, you agree that:",
      },
      {
        type: "list",
        items: [
          "The content is truthful, accurate and not misleading, and includes any information a buyer needs to avoid being misled.",
          "You have the right to use the text, photographs, logos and other materials you upload, and you do not infringe anyone's rights.",
          "The advertisement promotes lawful products or services and does not include prohibited content.",
          "Promotions and prices are clearly explained, and you will honour them for the period and conditions you advertise.",
          "CTMarket may label, display, moderate, decline or remove advertisements at its discretion, including where content may breach these Terms or the law.",
        ],
      },
      {
        type: "p",
        text: "Advertisements are the responsibility of the advertiser. Where CTMarket offers paid advertising features, any additional terms shown when you purchase them apply alongside these Terms.",
      },
    ],
  },
  {
    heading: "Prohibited activities",
    blocks: [
      {
        type: "p",
        text: "To keep CTMarket safe and lawful, you must not use the marketplace to:",
      },
      {
        type: "list",
        items: [
          "Offer or seek illegal products, stolen or counterfeit goods, drugs, weapons, protected wildlife, adult content, or any product or service that is unlawful in Sierra Leone.",
          "Post false, fraudulent or misleading listings, adverts or messages, or impersonate any person or business.",
          "Manipulate prices, reviews, favourites, search results or orders, or use multiple accounts to abuse the marketplace.",
          "Send spam, harassment, hateful content or threats, or misuse another person's contact details.",
          "Upload viruses, attempt to access systems or data you are not authorised to access, scrape the site at scale, or interfere with its operation or security.",
          "Attempt to bypass security controls, row-level protections or moderation decisions, or help anyone else to do so.",
          "Breach any applicable law, including consumer protection, privacy, tax and advertising laws.",
        ],
      },
      {
        type: "p",
        text: "We may investigate suspected prohibited activity and cooperate with the police and other competent authorities where required or appropriate.",
      },
    ],
  },
  {
    heading: "Privacy and personal information",
    blocks: [
      {
        type: "p",
        text: "We take the protection of personal information seriously. Our Privacy Policy explains what information we collect, why we collect it, how it is used and shared, how long we keep it, and how you can contact us about your information.",
      },
      {
        type: "p",
        text: "In particular: seller contact details you add to your seller profile are shared with buyers so they can call or send WhatsApp order enquiries; product photographs are displayed publicly; and seller verification photographs and documents are stored privately and are never published as product images or included in WhatsApp order messages.",
      },
      {
        type: "p",
        text: "When you accept these Terms and the Privacy Policy, we record the versions you accepted, the time of acceptance and whether the acceptance relates to your account or your device, as described in the Privacy Policy.",
      },
    ],
  },
  {
    heading: "Account suspension and moderation",
    blocks: [
      {
        type: "p",
        text: "We want CTMarket to be a trusted place to buy and sell. CTMarket may review listings, advertisements, accounts and activity, and may take reasonable moderation action where it believes there is a breach of these Terms, a risk of fraud or harm, an infringement of someone's rights, or a legal or regulatory requirement to act.",
      },
      {
        type: "list",
        items: [
          "Moderation action may include hiding, editing or removing content; limiting features; pausing a seller's ability to list; suspending or closing an account; or reporting activity to the relevant authorities.",
          "Where it is reasonable and lawful to do so, we will tell you the reason for a moderation decision and give you an opportunity to respond or appeal through our contact page.",
          "We may preserve records relating to a suspended account where needed for legal, fraud-prevention, dispute-resolution or safety reasons.",
          "If your account is suspended, you must not create a new account to avoid the suspension.",
        ],
      },
    ],
  },
  {
    heading: "External services",
    blocks: [
      {
        type: "p",
        text: "CTMarket relies on and links to services provided by other companies, including WhatsApp (provided by Meta), hosting and infrastructure providers, email delivery services, authentication and database providers, and mapping services. These external services are not controlled by CTMarket and are governed by their own terms and privacy policies.",
      },
      {
        type: "p",
        text: "When you open WhatsApp from CTMarket, your device will open WhatsApp or WhatsApp Web and you will be leaving CTMarket's environment. We are not responsible for the availability, content, security or data practices of external services, to the extent permitted by applicable law. We encourage you to review the terms and privacy policies of any external service you use.",
      },
    ],
  },
  {
    heading: "Limitation of liability",
    blocks: [
      {
        type: "p",
        text: "We work hard to keep CTMarket useful, accurate and available, but the marketplace is provided on an \"as available\" and \"as is\" basis. To the fullest extent permitted by applicable law:",
      },
      {
        type: "list",
        items: [
          "CTMarket does not guarantee that the website will always be available, uninterrupted, secure or error-free, or that listings, advertisements and other content are accurate, complete or lawful; sellers and advertisers are responsible for their own content.",
          "CTMarket is not a party to sales or other transactions agreed directly between buyers and sellers, does not guarantee that a buyer or seller will complete a transaction, and is not responsible for the quality, safety, legality or delivery of products or services unless the law says otherwise.",
          "CTMarket is not responsible for losses arising from payments made outside its payment system, as explained in the Payments section, to the extent permitted by applicable law.",
          "CTMarket will not be liable for indirect or consequential losses, loss of profit, loss of business, loss of opportunity or loss of data arising from your use of the marketplace, to the extent permitted by applicable law.",
        ],
      },
      {
        type: "p",
        text: "Nothing in these Terms excludes or limits any liability that cannot legally be excluded or limited under the laws of Sierra Leone, including liability for death or personal injury caused by our negligence, fraud or fraudulent misrepresentation, or any liability that remains under consumer protection law. If any limit in these Terms is found to be unenforceable, it will apply only to the maximum extent permitted by law, and the remaining provisions will continue to apply.",
      },
    ],
  },
  {
    heading: "Changes to the terms",
    blocks: [
      {
        type: "p",
        text: "We may update these Terms & Conditions and our Privacy Policy from time to time to reflect changes in the law, in CTMarket's features or in how the marketplace operates. When we make changes, we will publish a new version with a version number and effective date.",
      },
      {
        type: "list",
        items: [
          "For material changes, we will ask you to review and accept the updated Terms & Conditions and Privacy Policy before you continue using protected marketplace features.",
          "Accepting the updated version creates a new acceptance record against your account (or your device, if you are not signed in) showing the versions you accepted.",
          "Your previous acceptance records are kept so we can show which version applied at a given time.",
          "If you do not accept an updated version, you will not be able to continue using the protected marketplace features, but you may still review the documents and leave the site.",
          "Continued use of CTMarket after an updated version takes effect is subject to that updated version.",
        ],
      },
    ],
  },
  {
    heading: "Contact and complaints",
    blocks: [
      {
        type: "p",
        text: "CTMarket's official support email address, telephone number and office address are not published yet. So that we do not mislead you with placeholder details, the official way to reach us is through the [contact page](/contact) on this website, or through the account and order tools available when you sign in.",
      },
      {
        type: "p",
        text: "When you contact us about a complaint, please include your account email, the seller's store name, the order or product concerned, and a clear description of what happened. For order-specific problems, please contact the seller first using the details they provided, then contact us through the [contact page](/contact) if the matter is not resolved.",
      },
      {
        type: "p",
        text: "We will review complaints fairly and respond within a reasonable time. Nothing in these Terms prevents you from reporting suspected fraud or other unlawful conduct to the police or another competent authority, or from seeking legal advice about your rights under the laws of Sierra Leone.",
      },
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalDocument
      eyebrow="Legal"
      title="Terms & Conditions"
      version={TERMS_VERSION}
      effectiveLabel={POLICY_EFFECTIVE_LABEL}
      intro="These Terms & Conditions explain the rules for buying, selling, advertising and communicating on CTMarket, including how WhatsApp Direct Ordering works and how payments made outside CTMarket are handled. Please read them carefully before using the marketplace."
      sections={sections}
      crossLink={{
        label: `Read the Privacy Policy (Version ${PRIVACY_VERSION})`,
        href: "/privacy",
      }}
    />
  );
}
