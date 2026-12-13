import { BRAND } from '@hg/case-lifecycle'

/**
 * The closure notice (docs/operations/site_closure.md). Plain and factual:
 * what stopped, what still works for someone who already has a review, and
 * how to reach a person. No promises the founder has not made — no refund
 * amounts, no deletion date. Spanish twin checked by the parity test.
 */
export const CLOSED_CONTENT = {
  en: {
    banner: `${BRAND.name} has closed. We are not taking new reviews. If you already have one, sign in to download your report and documents.`,
    title: `${BRAND.name} has closed`,
    lead: 'We are no longer taking new reviews, free checks, accounts or orders. Thank you to every family and lawyer who trusted us with a court record.',
    haveTitle: 'If you already have a review',
    have: [
      'Your account stays open. Sign in to read and download your report and the documents you sent us.',
      'If you paid and your report is not ready yet, email us and we will tell you what happens next.',
      'You can ask us to delete your account and records at any time from your account page, or by email.',
    ],
    signIn: 'Sign in to your account',
    reviews: 'Go to your reviews',
    counsel: 'Go to your matters',
    contactTitle: 'Questions',
    contact: 'Email us at',
    elsewhereTitle: 'If you need help with a case',
    elsewhere: 'The State Bar of Texas Lawyer Referral & Information Service can help you find a licensed Texas attorney.',
    lris: 'State Bar of Texas Lawyer Referral & Information Service',
  },
  es: {
    banner: `${BRAND.name} ha cerrado. Ya no aceptamos nuevas revisiones. Si ya tiene una, inicie sesión para descargar su informe y sus documentos.`,
    title: `${BRAND.name} ha cerrado`,
    lead: 'Ya no aceptamos nuevas revisiones, revisiones gratuitas, cuentas ni pedidos. Gracias a cada familia y abogado que nos confió un expediente.',
    haveTitle: 'Si ya tiene una revisión',
    have: [
      'Su cuenta sigue abierta. Inicie sesión para leer y descargar su informe y los documentos que nos envió.',
      'Si pagó y su informe aún no está listo, escríbanos y le diremos qué sigue.',
      'Puede pedirnos que borremos su cuenta y sus registros en cualquier momento desde la página de su cuenta o por correo.',
    ],
    signIn: 'Iniciar sesión en su cuenta',
    reviews: 'Ir a sus revisiones',
    counsel: 'Ir a sus asuntos',
    contactTitle: 'Preguntas',
    contact: 'Escríbanos a',
    elsewhereTitle: 'Si necesita ayuda con un caso',
    elsewhere: 'El Servicio de Referencia e Información de Abogados del State Bar of Texas puede ayudarle a encontrar un abogado con licencia en Texas.',
    lris: 'Servicio de Referencia de Abogados del State Bar of Texas',
  },
}
