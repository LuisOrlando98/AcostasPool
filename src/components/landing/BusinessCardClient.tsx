"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

type Lang = "en" | "es";

type BusinessCardClientProps = {
  phoneDisplay: string;
  phoneE164: string;
  email: string;
  instagramUrl: string;
  facebookUrl: string | null;
  tiktokUrl: string | null;
  youtubeUrl: string | null;
  whatsappUrls: Record<Lang, string>;
  coverImage: string;
  serviceAreas: string[];
  hours: { opens: string; closes: string };
};

const COPY = {
  en: {
    tagline: "Premium weekly pool maintenance",
    region: "South Florida",
    verified: "Licensed & insured",
    call: "Call us",
    callHint: "Talk to our team",
    whatsapp: "WhatsApp",
    whatsappHint: "Chat with us — fast replies",
    instagram: "Follow us on Instagram",
    instagramHint: "@acostas_pool",
    save: "Save our contact",
    saveHint: "Add AcostasPool to your phone",
    email: "Email us",
    website: "Visit our website",
    websiteHint: "acostaspool.com",
    quote: "Request a free quote",
    hoursTitle: "Hours",
    hoursValue: (opens: string, closes: string) => `Mon – Sat · ${opens} – ${closes}`,
    areasTitle: "Service area",
    share: "Share",
    copied: "Link copied",
    services: ["Weekly cleaning", "Water chemistry", "Equipment repair", "Green-to-clean"],
    more: "More",
  },
  es: {
    tagline: "Mantenimiento premium de piscinas",
    region: "Sur de Florida",
    verified: "Con licencia y seguro",
    call: "Llámanos",
    callHint: "Habla con nuestro equipo",
    whatsapp: "WhatsApp",
    whatsappHint: "Escríbenos — respondemos rápido",
    instagram: "Síguenos en Instagram",
    instagramHint: "@acostas_pool",
    save: "Guarda nuestro contacto",
    saveHint: "Agrega AcostasPool a tu teléfono",
    email: "Escríbenos un email",
    website: "Visita nuestra web",
    websiteHint: "acostaspool.com",
    quote: "Pide un presupuesto gratis",
    hoursTitle: "Horario",
    hoursValue: (opens: string, closes: string) => `Lun – Sáb · ${opens} – ${closes}`,
    areasTitle: "Zona de servicio",
    share: "Compartir",
    copied: "Enlace copiado",
    services: ["Limpieza semanal", "Química del agua", "Reparación de equipos", "Rescate de piscina verde"],
    more: "Más",
  },
} as const;

function formatHour(value: string, lang: Lang) {
  const [hour, minute] = value.split(":").map(Number);
  const date = new Date(2000, 0, 1, hour, minute);
  return new Intl.DateTimeFormat(lang === "es" ? "es-US" : "en-US", {
    hour: "numeric",
    minute: minute ? "2-digit" : undefined,
  }).format(date);
}

/* ---------------------------------- icons --------------------------------- */

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function PhoneIcon() {
  return (
    <svg {...iconProps}>
      <path d="M5.2 3.5h3.1l1.6 4-2 1.6a13 13 0 0 0 7 7l1.6-2 4 1.6v3.1a1.9 1.9 0 0 1-2 1.9A16.6 16.6 0 0 1 3.3 5.5a1.9 1.9 0 0 1 1.9-2Z" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2.2a9.7 9.7 0 0 0-8.4 14.6L2.3 21.8l5.1-1.3A9.7 9.7 0 1 0 12 2.2Zm0 17.7c-1.5 0-2.9-.4-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 19.9Zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6.5-.1 1.4-.6 1.6-1.1.2-.6.2-1 .1-1.1l-.5-.3Z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg {...iconProps}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ContactIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="9" cy="9" r="3.4" />
      <path d="M3 19.5a6 6 0 0 1 12 0" />
      <path d="M18.5 8v6M15.5 11h6" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg {...iconProps}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" />
      <path d="M5 12.5v5.5A2 2 0 0 0 7 20h10a2 2 0 0 0 2-2v-5.5" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg {...iconProps} strokeWidth={2}>
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg {...iconProps} strokeWidth={2}>
      <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" />
      <path d="m8.8 12 2.2 2.2 4.2-4.4" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

function SocialGlyph({ kind }: { kind: "facebook" | "tiktok" | "youtube" }) {
  if (kind === "facebook") {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M13.5 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3a21 21 0 0 0-2.3-.1c-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21h3.1Z" />
      </svg>
    );
  }
  if (kind === "tiktok") {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M16.6 3h-3v12.3a2.7 2.7 0 1 1-2.7-2.7c.3 0 .5 0 .8.1V9.6a5.8 5.8 0 1 0 4.9 5.7V9.1a7.4 7.4 0 0 0 4.3 1.4V7.4A4.3 4.3 0 0 1 16.6 3Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M21.6 8.2a2.9 2.9 0 0 0-2-2.1C18 5.6 12 5.6 12 5.6s-6 0-7.6.5a2.9 2.9 0 0 0-2 2.1C2 9.8 2 12 2 12s0 2.2.4 3.8a2.9 2.9 0 0 0 2 2.1c1.6.5 7.6.5 7.6.5s6 0 7.6-.5a2.9 2.9 0 0 0 2-2.1C22 14.2 22 12 22 12s0-2.2-.4-3.8ZM10 15.1V8.9L15.2 12 10 15.1Z" />
    </svg>
  );
}

/* --------------------------------- action --------------------------------- */

type ActionProps = {
  href: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  tone: "primary" | "whatsapp" | "instagram" | "light";
  external?: boolean;
  download?: boolean;
};

const TONES: Record<ActionProps["tone"], { card: string; badge: string; text: string; hint: string; chevron: string }> = {
  primary: {
    card: "bg-gradient-to-r from-[#0b4fb3] to-[#1b8fe0] shadow-[0_12px_28px_-12px_rgba(17,99,204,0.75)]",
    badge: "bg-white/15 text-white",
    text: "text-white",
    hint: "text-white/75",
    chevron: "text-white/70",
  },
  whatsapp: {
    card: "bg-gradient-to-r from-[#13a650] to-[#25d366] shadow-[0_12px_28px_-12px_rgba(19,166,80,0.75)]",
    badge: "bg-white/15 text-white",
    text: "text-white",
    hint: "text-white/80",
    chevron: "text-white/70",
  },
  instagram: {
    card: "bg-gradient-to-r from-[#7b2ff7] via-[#e1306c] to-[#f9a03f] shadow-[0_12px_28px_-12px_rgba(225,48,108,0.7)]",
    badge: "bg-white/15 text-white",
    text: "text-white",
    hint: "text-white/80",
    chevron: "text-white/70",
  },
  light: {
    card: "bg-white ring-1 ring-slate-200 shadow-[0_8px_20px_-14px_rgba(15,23,42,0.35)]",
    badge: "bg-sky-50 text-[#0b4fb3]",
    text: "text-slate-900",
    hint: "text-slate-500",
    chevron: "text-slate-300",
  },
};

function Action({ href, label, hint, icon, tone, external, download }: ActionProps) {
  const style = TONES[tone];
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      {...(download ? { download: "AcostasPool.vcf" } : {})}
      className={`group flex min-h-[64px] items-center gap-4 rounded-2xl px-4 py-3 transition active:scale-[0.98] ${style.card}`}
    >
      <span className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl ${style.badge}`}>
        <span className="h-6 w-6">{icon}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[15px] font-semibold leading-tight ${style.text}`}>{label}</span>
        {hint ? <span className={`mt-0.5 block truncate text-[12.5px] ${style.hint}`}>{hint}</span> : null}
      </span>
      <span className={`h-5 w-5 flex-shrink-0 transition group-hover:translate-x-0.5 ${style.chevron}`}>
        <ChevronIcon />
      </span>
    </a>
  );
}

/* ---------------------------------- page ---------------------------------- */

export default function BusinessCardClient({
  phoneDisplay,
  phoneE164,
  email,
  instagramUrl,
  facebookUrl,
  tiktokUrl,
  youtubeUrl,
  whatsappUrls,
  coverImage,
  serviceAreas,
  hours,
}: BusinessCardClientProps) {
  const [lang, setLang] = useState<Lang>("en");
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const preferred = navigator.language?.toLowerCase().startsWith("es") ? "es" : "en";
    // Idioma del teléfono del cliente; solo se lee una vez al abrir la tarjeta.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLang(preferred);
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const copy = COPY[lang];

  const handleShare = async () => {
    const url = window.location.href.split("?")[0];
    const data = { title: "AcostasPool", text: copy.tagline, url };
    try {
      if (navigator.share) {
        await navigator.share(data);
        return;
      }
      await navigator.clipboard.writeText(url);
      setToast(copy.copied);
    } catch {
      // El usuario canceló el diálogo de compartir: no hay nada que hacer.
    }
  };

  const extraSocials = [
    facebookUrl ? { kind: "facebook" as const, href: facebookUrl, label: "Facebook" } : null,
    tiktokUrl ? { kind: "tiktok" as const, href: tiktokUrl, label: "TikTok" } : null,
    youtubeUrl ? { kind: "youtube" as const, href: youtubeUrl, label: "YouTube" } : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <main className="min-h-[100dvh] bg-[#eef4fb] text-slate-900 [padding-bottom:env(safe-area-inset-bottom)]">
      <div className="mx-auto w-full max-w-[460px] pb-10">
        {/* Cover */}
        <div className="relative h-[210px] overflow-hidden sm:mt-6 sm:rounded-t-[28px]">
          <Image src={coverImage} alt="" fill priority sizes="460px" className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0b2a5b]/55 via-[#0b2a5b]/35 to-[#0b2a5b]/85" />
          <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-[max(14px,env(safe-area-inset-top))]">
            <div className="flex rounded-full bg-white/15 p-0.5 text-[12px] font-semibold text-white backdrop-blur">
              {(["en", "es"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setLang(option)}
                  aria-pressed={lang === option}
                  className={`rounded-full px-3 py-1 transition ${
                    lang === option ? "bg-white text-[#0b2a5b]" : "text-white/85"
                  }`}
                >
                  {option.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleShare}
              className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur transition active:scale-95"
            >
              <span className="h-4 w-4">
                <ShareIcon />
              </span>
              {copy.share}
            </button>
          </div>
        </div>

        {/* Identity */}
        <section className="relative -mt-16 px-4">
          <div className="rounded-[28px] bg-white px-5 pb-6 pt-14 text-center shadow-[0_24px_60px_-30px_rgba(11,42,91,0.55)] ring-1 ring-slate-100">
            <div className="absolute left-1/2 top-0 h-[104px] w-[104px] -translate-x-1/2 -translate-y-1/2 rounded-[30px] bg-white p-2 shadow-[0_16px_36px_-16px_rgba(11,42,91,0.6)] ring-1 ring-slate-100">
              <Image
                src="/newlogo.png"
                alt="AcostasPool"
                width={160}
                height={160}
                priority
                className="h-full w-full object-contain"
              />
            </div>
            <h1 className="text-[26px] font-bold tracking-tight text-[#0b2a5b]">AcostasPool</h1>
            <p className="mt-1 text-[15px] text-slate-600">{copy.tagline}</p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[12px] font-semibold">
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-[#0b4fb3]">
                <span className="h-3.5 w-3.5">
                  <PinIcon />
                </span>
                {copy.region}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">
                <span className="h-3.5 w-3.5">
                  <ShieldIcon />
                </span>
                {copy.verified}
              </span>
            </div>

            {/* Quick actions */}
            <div className="mt-5 grid grid-cols-4 gap-2">
              {[
                { href: `tel:${phoneE164}`, label: copy.call.split(" ")[0], icon: <PhoneIcon />, external: false },
                { href: whatsappUrls[lang], label: "WhatsApp", icon: <WhatsAppIcon />, external: true },
                { href: instagramUrl, label: "Instagram", icon: <InstagramIcon />, external: true },
                { href: `mailto:${email}`, label: "Email", icon: <MailIcon />, external: false },
              ].map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  className="flex flex-col items-center gap-1.5 rounded-2xl bg-slate-50 py-3 text-[11.5px] font-semibold text-[#0b2a5b] ring-1 ring-slate-100 transition active:scale-95"
                >
                  <span className="h-6 w-6 text-[#0b4fb3]">{item.icon}</span>
                  {item.label}
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* Main actions */}
        <section className="mt-5 space-y-3 px-4">
          <Action href={`tel:${phoneE164}`} label={copy.call} hint={phoneDisplay} icon={<PhoneIcon />} tone="primary" />
          <Action
            href={whatsappUrls[lang]}
            label={copy.whatsapp}
            hint={copy.whatsappHint}
            icon={<WhatsAppIcon />}
            tone="whatsapp"
            external
          />
          <Action
            href={instagramUrl}
            label={copy.instagram}
            hint={copy.instagramHint}
            icon={<InstagramIcon />}
            tone="instagram"
            external
          />
          <Action href="/card/vcard" label={copy.save} hint={copy.saveHint} icon={<ContactIcon />} tone="light" download />
          <Action href={`mailto:${email}`} label={copy.email} hint={email} icon={<MailIcon />} tone="light" />
          <Action href="/" label={copy.website} hint={copy.websiteHint} icon={<GlobeIcon />} tone="light" />
        </section>

        {/* Services */}
        <section className="mt-6 px-4">
          <div className="flex flex-wrap justify-center gap-2">
            {copy.services.map((service) => (
              <span
                key={service}
                className="rounded-full bg-white px-3 py-1.5 text-[12.5px] font-medium text-slate-700 ring-1 ring-slate-200"
              >
                {service}
              </span>
            ))}
          </div>
          <a
            href="/contact"
            className="mt-4 flex h-12 items-center justify-center rounded-2xl bg-[#0b2a5b] text-[15px] font-semibold text-white shadow-[0_12px_28px_-14px_rgba(11,42,91,0.9)] transition active:scale-[0.98]"
          >
            {copy.quote}
          </a>
        </section>

        {/* Info */}
        <section className="mt-6 px-4">
          <div className="divide-y divide-slate-100 rounded-[22px] bg-white ring-1 ring-slate-100">
            <div className="flex gap-3 px-4 py-3.5">
              <span className="mt-0.5 h-5 w-5 flex-shrink-0 text-[#0b4fb3]">
                <ClockIcon />
              </span>
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  {copy.hoursTitle}
                </p>
                <p className="mt-0.5 text-[14.5px] text-slate-800">
                  {copy.hoursValue(formatHour(hours.opens, lang), formatHour(hours.closes, lang))}
                </p>
              </div>
            </div>
            <div className="flex gap-3 px-4 py-3.5">
              <span className="mt-0.5 h-5 w-5 flex-shrink-0 text-[#0b4fb3]">
                <PinIcon />
              </span>
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  {copy.areasTitle}
                </p>
                <p className="mt-0.5 text-[14.5px] leading-snug text-slate-800">{serviceAreas.join(" · ")}</p>
              </div>
            </div>
          </div>
        </section>

        {extraSocials.length > 0 ? (
          <section className="mt-6 flex justify-center gap-3 px-4">
            {extraSocials.map((social) => (
              <a
                key={social.kind}
                href={social.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={social.label}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#0b2a5b] ring-1 ring-slate-200 transition active:scale-95"
              >
                <span className="h-5 w-5">
                  <SocialGlyph kind={social.kind} />
                </span>
              </a>
            ))}
          </section>
        ) : null}

        <p className="mt-8 text-center text-[12px] text-slate-400">
          © {new Date().getFullYear()} AcostasPool · {phoneDisplay}
        </p>
      </div>

      {toast ? (
        <div
          role="status"
          className="fixed inset-x-0 bottom-[max(20px,env(safe-area-inset-bottom))] z-50 mx-auto w-max rounded-full bg-slate-900 px-4 py-2 text-[13px] font-semibold text-white shadow-lg"
        >
          {toast}
        </div>
      ) : null}
    </main>
  );
}
