import path from "path";
import { readFile } from "fs/promises";
import sharp from "sharp";
import { LANDING_CONTACT, getLandingSiteUrl } from "@/lib/landing-config";
import { getSiteSocialLinks } from "@/lib/site-settings";

export const runtime = "nodejs";

const FALLBACK_INSTAGRAM_URL = "https://www.instagram.com/acostas_pool/";
const PHOTO_SIZE_PX = 256;

/** vCard text values escape backslash, comma, semicolon and newlines (RFC 6350 §3.4). */
function escapeVCard(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;").replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 octets must be folded with CRLF + space. */
function foldLine(line: string) {
  if (line.length <= 75) {
    return line;
  }
  const parts = [line.slice(0, 75)];
  for (let index = 75; index < line.length; index += 74) {
    parts.push(` ${line.slice(index, index + 74)}`);
  }
  return parts.join("\r\n");
}

let cachedPhoto: string | null | undefined;

/** Small JPEG of the logo, embedded so iOS/Android show it on the saved contact. */
async function loadPhotoBase64() {
  if (cachedPhoto !== undefined) {
    return cachedPhoto;
  }
  try {
    const source = await readFile(path.join(process.cwd(), "public", "newlogo.png"));
    const jpeg = await sharp(source)
      .resize(PHOTO_SIZE_PX, PHOTO_SIZE_PX, { fit: "contain", background: "#ffffff" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82 })
      .toBuffer();
    cachedPhoto = jpeg.toString("base64");
  } catch (error) {
    console.error("[card vcard] could not build contact photo", error);
    cachedPhoto = null;
  }
  return cachedPhoto;
}

/**
 * "Save our contact": a vCard 3.0 file (the version iPhone and Android both
 * import) with phone, WhatsApp, email, website, Instagram and the logo.
 */
export async function GET() {
  const siteUrl = getLandingSiteUrl();
  const social = await getSiteSocialLinks().catch(() => ({ instagramUrl: null }));
  const instagram = social.instagramUrl || FALLBACK_INSTAGRAM_URL;
  const whatsapp = `https://wa.me/${LANDING_CONTACT.phoneE164.replace("+", "")}`;
  const photo = await loadPhotoBase64();

  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    "N:;AcostasPool;;;",
    "FN:AcostasPool",
    "ORG:AcostasPool",
    `TITLE:${escapeVCard("Pool Service & Maintenance")}`,
    `TEL;TYPE=WORK,VOICE,pref:${LANDING_CONTACT.phoneE164}`,
    `EMAIL;TYPE=WORK,INTERNET:${LANDING_CONTACT.supportEmail}`,
    `URL;TYPE=WORK:${siteUrl}`,
    `ADR;TYPE=WORK:;;;Miami;FL;;USA`,
    `X-SOCIALPROFILE;TYPE=instagram:${instagram}`,
    `item1.URL:${instagram}`,
    "item1.X-ABLabel:Instagram",
    `item2.URL:${whatsapp}`,
    "item2.X-ABLabel:WhatsApp",
    `NOTE:${escapeVCard(
      "Premium weekly pool maintenance in South Florida. Mon-Sat 8 AM - 6 PM. WhatsApp: " +
        LANDING_CONTACT.phoneDisplay
    )}`,
    ...(photo ? [`PHOTO;ENCODING=b;TYPE=JPEG:${photo}`] : []),
    `REV:${new Date().toISOString()}`,
    "END:VCARD",
  ];

  const body = lines.map(foldLine).join("\r\n") + "\r\n";

  return new Response(body, {
    headers: {
      "Content-Type": "text/vcard; charset=utf-8",
      "Content-Disposition": 'attachment; filename="AcostasPool.vcf"',
      "Cache-Control": "public, max-age=3600",
    },
  });
}
