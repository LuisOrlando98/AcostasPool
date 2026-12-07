import type { Metadata, Viewport } from "next";
import BusinessCardClient from "@/components/landing/BusinessCardClient";
import {
  LANDING_BUSINESS_HOURS,
  LANDING_CONTACT,
  LANDING_IMAGES,
  LANDING_SERVICE_AREAS,
  buildLandingMetadata,
  buildWhatsAppLink,
} from "@/lib/landing-config";
import { getSiteSocialLinks } from "@/lib/site-settings";

export const metadata: Metadata = buildLandingMetadata({
  path: "/card",
  title: "AcostasPool | Contact card",
  description:
    "Call, WhatsApp, follow and save the contact of AcostasPool, premium weekly pool maintenance in South Florida.",
});

export const viewport: Viewport = {
  themeColor: "#0b2a5b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/** Used when the admin has not set the link in Settings > Social links. */
const FALLBACK_INSTAGRAM_URL = "https://www.instagram.com/acostas_pool/";

/**
 * Digital business card: one page to share by QR, link-in-bio or text message,
 * with call, WhatsApp, Instagram, email and "save contact" (vCard) actions.
 * Social links come from the admin settings, so the card follows any change.
 */
export default async function BusinessCardPage() {
  // La tarjeta se comparte en impreso y por QR: nunca debe caerse por la base de datos.
  const social = await getSiteSocialLinks().catch((error: unknown) => {
    console.error("[card] could not load social links", error);
    return { instagramUrl: null, facebookUrl: null, tiktokUrl: null, youtubeUrl: null };
  });

  return (
    <BusinessCardClient
      phoneDisplay={LANDING_CONTACT.phoneDisplay}
      phoneE164={LANDING_CONTACT.phoneE164}
      email={LANDING_CONTACT.supportEmail}
      instagramUrl={social.instagramUrl || FALLBACK_INSTAGRAM_URL}
      facebookUrl={social.facebookUrl}
      tiktokUrl={social.tiktokUrl}
      youtubeUrl={social.youtubeUrl}
      whatsappUrls={{
        en: buildWhatsAppLink("Hi AcostasPool! I'd like information about your pool service."),
        es: buildWhatsAppLink("¡Hola AcostasPool! Quisiera información sobre su servicio de piscinas."),
      }}
      coverImage={LANDING_IMAGES.underwaterView.src}
      serviceAreas={[...LANDING_SERVICE_AREAS]}
      hours={{ opens: LANDING_BUSINESS_HOURS.opens, closes: LANDING_BUSINESS_HOURS.closes }}
    />
  );
}
