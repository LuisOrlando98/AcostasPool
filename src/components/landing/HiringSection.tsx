"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { LandingLocale } from "@/components/landing/preferences";

type FieldKey = "name" | "phone" | "email" | "notes";

type FieldErrors = Partial<Record<FieldKey, string>>;

type HiringFormState = Record<FieldKey, string>;

type SubmitStatus = "idle" | "sending" | "success" | "error";

/** Espejo del esquema zod de /api/contact/careers. */
const FIELD_LIMITS = {
  name: { min: 2, max: 120 },
  phone: { min: 7, max: 40 },
  email: { max: 180 },
  notes: { max: 2000 },
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HONEYPOT_FIELD_NAME = "careers_reference";
const CAREERS_ENDPOINT = "/api/contact/careers";

const FIELD_ERROR_CLASS =
  "normal-case tracking-normal text-[0.72rem] font-semibold text-[#b33b3b] [[data-theme=night]_&]:text-[#ff9b9b]";
const HONEYPOT_WRAPPER_CLASS = "absolute -left-[9999px] top-auto h-px w-px overflow-hidden";

const HIRING_COPY: Record<
  LandingLocale,
  {
    kicker: string;
    title: string;
    subtitle: string;
    pitch: string;
    callPromise: string;
    perks: [string, string, string];
    tags: [string, string, string];
    stepsTitle: string;
    steps: [string, string, string];
    formTitle: string;
    formSubtitle: string;
    labels: Record<FieldKey, string>;
    notesPlaceholder: string;
    actions: { send: string; sending: string };
    feedback: { success: string; sendError: string; reviewFields: string };
    errors: Record<FieldKey, string>;
  }
> = {
  en: {
    kicker: "Work with us",
    title: "Work with us, grow with us.",
    subtitle: "We are looking for professional pool technicians in South Florida.",
    pitch:
      "If you have experience in pool maintenance, water chemistry, or equipment service, we want to meet you. Leave us your info and we will take care of the rest.",
    callPromise: "We will call you back in less than 24 hours.",
    perks: [
      "Steady weekly routes and real growth",
      "Tools, checklists, and a tech app that works",
      "A team that values professional pool work",
    ],
    tags: ["Pool technicians", "South Florida", "Call back in < 24h"],
    stepsTitle: "How it works",
    steps: [
      "Send us your info in one minute",
      "We call you in less than 24 hours",
      "Meet the team and start your routes",
    ],
    formTitle: "Apply in one minute",
    formSubtitle: "Leave your contact info and tell us about your experience.",
    labels: {
      name: "Full name",
      phone: "Phone",
      email: "Email",
      notes: "About you",
    },
    notesPlaceholder:
      "Years of experience, areas you cover, certifications, current availability...",
    actions: { send: "Send application", sending: "Sending..." },
    feedback: {
      success: "Application sent. We will call you in less than 24 hours.",
      sendError: "Could not send your application.",
      reviewFields: "Please review the highlighted fields.",
    },
    errors: {
      name: "Enter your full name (at least 2 characters).",
      phone: "Enter a phone number we can call (at least 7 digits).",
      email: "Enter a valid email address.",
      notes: "This field must be 2000 characters or fewer.",
    },
  },
  es: {
    kicker: "Trabaja con nosotros",
    title: "Trabaja con nosotros, crece con nosotros.",
    subtitle: "Buscamos piscineros profesionales en el sur de Florida.",
    pitch:
      "Si tienes experiencia en mantenimiento de piscinas, química del agua o servicio de equipos, queremos conocerte. Déjanos tus datos y nosotros nos encargamos del resto.",
    callPromise: "Te llamaremos en menos de 24 horas.",
    perks: [
      "Rutas semanales estables y crecimiento real",
      "Herramientas, checklists y una app de técnico que funciona",
      "Un equipo que valora el trabajo profesional de piscinas",
    ],
    tags: ["Piscineros", "Sur de Florida", "Te llamamos en < 24h"],
    stepsTitle: "Cómo funciona",
    steps: [
      "Envíanos tus datos en un minuto",
      "Te llamamos en menos de 24 horas",
      "Conoce al equipo y empieza tus rutas",
    ],
    formTitle: "Aplica en un minuto",
    formSubtitle: "Déjanos tu contacto y cuéntanos tu experiencia.",
    labels: {
      name: "Nombre completo",
      phone: "Teléfono",
      email: "Correo",
      notes: "Sobre ti",
    },
    notesPlaceholder:
      "Años de experiencia, zonas que cubres, certificaciones, disponibilidad actual...",
    actions: { send: "Enviar solicitud", sending: "Enviando..." },
    feedback: {
      success: "Solicitud enviada. Te llamaremos en menos de 24 horas.",
      sendError: "No se pudo enviar tu solicitud.",
      reviewFields: "Revisa los campos marcados.",
    },
    errors: {
      name: "Escribe tu nombre completo (mínimo 2 caracteres).",
      phone: "Escribe un teléfono al que podamos llamarte (mínimo 7 dígitos).",
      email: "Escribe un correo válido.",
      notes: "Este campo debe tener 2000 caracteres o menos.",
    },
  },
};

type HiringCopy = (typeof HIRING_COPY)[LandingLocale];

const INITIAL_STATE: HiringFormState = { name: "", phone: "", email: "", notes: "" };
const REQUIRED_FIELDS: readonly FieldKey[] = ["name", "phone", "email"];

function isWithin(value: string, limits: { min?: number; max: number }) {
  const length = value.trim().length;
  return length >= (limits.min ?? 0) && length <= limits.max;
}

function validateForm(form: HiringFormState, copy: HiringCopy): FieldErrors {
  const errors: FieldErrors = {};
  if (!isWithin(form.name, FIELD_LIMITS.name)) {
    errors.name = copy.errors.name;
  }
  if (!isWithin(form.phone, FIELD_LIMITS.phone)) {
    errors.phone = copy.errors.phone;
  }
  if (!EMAIL_PATTERN.test(form.email.trim()) || !isWithin(form.email, FIELD_LIMITS.email)) {
    errors.email = copy.errors.email;
  }
  if (!isWithin(form.notes, FIELD_LIMITS.notes)) {
    errors.notes = copy.errors.notes;
  }
  return errors;
}

export default function HiringSection({
  language = "en",
  revealAttribute,
}: {
  language?: LandingLocale;
  /** "" activa la animación de aparición; undefined la omite (mismo contrato que ClientLanding). */
  revealAttribute?: string;
}) {
  const copy = useMemo(() => HIRING_COPY[language], [language]);
  const [form, setForm] = useState<HiringFormState>(INITIAL_STATE);
  const [status, setStatus] = useState<SubmitStatus>("idle");
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [honeypot, setHoneypot] = useState("");

  useEffect(() => {
    setStatus("idle");
    setMessage("");
    setFieldErrors({});
  }, [copy]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Honeypot con contenido: casi seguro un bot. Se simula éxito sin red.
    if (honeypot.trim()) {
      setStatus("success");
      setMessage(copy.feedback.success);
      return;
    }

    const clientErrors = validateForm(form, copy);
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setStatus("error");
      setMessage(copy.feedback.reviewFields);
      const firstInvalid = (Object.keys(clientErrors) as FieldKey[])[0];
      document.getElementById(`hiring-field-${firstInvalid}`)?.focus();
      return;
    }

    setFieldErrors({});
    setStatus("sending");
    setMessage("");

    try {
      const response = await fetch(CAREERS_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          phone: form.phone,
          email: form.email,
          notes: form.notes || undefined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };

      if (response.status === 400) {
        const errors =
          Object.keys(validateForm(form, copy)).length > 0
            ? validateForm(form, copy)
            : (Object.fromEntries(
                REQUIRED_FIELDS.map((key) => [key, copy.feedback.reviewFields])
              ) as FieldErrors);
        setFieldErrors(errors);
        setStatus("error");
        setMessage(payload.error || copy.feedback.sendError);
        return;
      }
      if (!response.ok) {
        throw new Error(payload.error || copy.feedback.sendError);
      }

      setStatus("success");
      setMessage(copy.feedback.success);
      setForm(INITIAL_STATE);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : copy.feedback.sendError);
    }
  }

  function updateField(key: FieldKey, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  function fieldA11yProps(key: FieldKey) {
    const hasError = Boolean(fieldErrors[key]);
    return {
      id: `hiring-field-${key}`,
      "aria-invalid": hasError ? true : undefined,
      "aria-describedby": hasError ? `hiring-error-${key}` : undefined,
    };
  }

  function renderFieldError(key: FieldKey) {
    const error = fieldErrors[key];
    if (!error) {
      return null;
    }
    return (
      <span id={`hiring-error-${key}`} className={FIELD_ERROR_CLASS}>
        {error}
      </span>
    );
  }

  return (
    <section id="hiring" className="lp-section lp-hiring-section" aria-labelledby="hiring-title">
      <div className="lp-container">
        <div className="lp-hiring-band">
        <header className="lp-hiring-header" data-lp-reveal={revealAttribute}>
          <p className="lp-hiring-badge">
            <span className="lp-hiring-pulse" aria-hidden="true" />
            {copy.kicker}
          </p>
          <h2 id="hiring-title">{copy.title}</h2>
          <p className="lp-hiring-subtitle">{copy.subtitle}</p>
          <ul className="lp-hiring-tags">
            {copy.tags.map((tag) => (
              <li key={tag}>{tag}</li>
            ))}
          </ul>
        </header>

        <div className="lp-hiring-grid">
          <div className="lp-hiring-pitch" data-lp-reveal={revealAttribute}>
            <p className="lp-hiring-text">{copy.pitch}</p>
            <ul className="lp-hiring-perks">
              {copy.perks.map((perk) => (
                <li key={perk}>
                  <span className="lp-hiring-check" aria-hidden="true">
                    ✓
                  </span>
                  {perk}
                </li>
              ))}
            </ul>
            <div className="lp-hiring-steps">
              <p className="lp-hiring-steps-title">{copy.stepsTitle}</p>
              <ol>
                {copy.steps.map((step, index) => (
                  <li key={step}>
                    <span className="lp-hiring-step-number" aria-hidden="true">
                      {index + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
            </div>
            <p className="lp-hiring-promise">{copy.callPromise}</p>
          </div>

          <form
            className="lp-contact-form lp-surface lp-hiring-form"
            onSubmit={handleSubmit}
            data-lp-reveal={revealAttribute}
          >
            <div className="lp-contact-form-head">
              <h3>{copy.formTitle}</h3>
              <p>{copy.formSubtitle}</p>
            </div>

            <div className={HONEYPOT_WRAPPER_CLASS} aria-hidden="true">
              <label htmlFor="hiring-field-reference">Reference</label>
              <input
                id="hiring-field-reference"
                type="text"
                name={HONEYPOT_FIELD_NAME}
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(event) => setHoneypot(event.currentTarget.value)}
              />
            </div>

            <div className="lp-contact-form-grid">
              <label>
                {copy.labels.name}
                <input
                  type="text"
                  name="name"
                  required
                  autoComplete="name"
                  maxLength={FIELD_LIMITS.name.max}
                  value={form.name}
                  onChange={(event) => updateField("name", event.currentTarget.value)}
                  {...fieldA11yProps("name")}
                />
                {renderFieldError("name")}
              </label>

              <label>
                {copy.labels.phone}
                <input
                  type="tel"
                  name="phone"
                  required
                  autoComplete="tel"
                  maxLength={FIELD_LIMITS.phone.max}
                  value={form.phone}
                  onChange={(event) => updateField("phone", event.currentTarget.value)}
                  {...fieldA11yProps("phone")}
                />
                {renderFieldError("phone")}
              </label>

              <label>
                {copy.labels.email}
                <input
                  type="email"
                  name="email"
                  required
                  autoComplete="email"
                  maxLength={FIELD_LIMITS.email.max}
                  value={form.email}
                  onChange={(event) => updateField("email", event.currentTarget.value)}
                  {...fieldA11yProps("email")}
                />
                {renderFieldError("email")}
              </label>

              <label className="lp-contact-form-notes">
                {copy.labels.notes}
                <textarea
                  name="notes"
                  rows={4}
                  maxLength={FIELD_LIMITS.notes.max}
                  value={form.notes}
                  onChange={(event) => updateField("notes", event.currentTarget.value)}
                  placeholder={copy.notesPlaceholder}
                  {...fieldA11yProps("notes")}
                />
                {renderFieldError("notes")}
              </label>
            </div>

            <div className="lp-contact-form-actions">
              <button
                type="submit"
                className="lp-btn lp-btn-primary"
                disabled={status === "sending"}
              >
                {status === "sending" ? copy.actions.sending : copy.actions.send}
              </button>
              <p aria-live="polite" data-status={status}>
                {message}
              </p>
            </div>
          </form>
        </div>
        </div>
      </div>
    </section>
  );
}
