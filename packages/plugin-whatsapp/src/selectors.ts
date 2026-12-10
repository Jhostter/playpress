/**
 * Selectores centralizados para WhatsApp Web.
 *
 * WhatsApp Web ofusca sus clases CSS y las cambia con cada despliegue.
 * Por eso TODO selector de este plugin pasa por este archivo: si WhatsApp
 * cambia su DOM, este es el UNICO lugar que hay que tocar.
 *
 * Preferimos, en este orden: data-testid / atributos estables > roles ARIA
 * + texto accesible > atributos como aria-label (cuidado: cambian con el idioma).
 */
export const selectors = {
  qrCode: 'canvas[aria-label="Scan this QR code to link a device!"], canvas[aria-label*="codigo QR"], canvas[aria-label*="código QR"]',
  chatList: 'div[aria-label="Chat list"], div[aria-label="Lista de chats"]',
  searchBox: 'div[contenteditable="true"][data-tab="3"]',
  messageInput: 'footer div[contenteditable="true"][data-tab="10"]',
  sendButton: 'button[aria-label="Send"], button[aria-label="Enviar"]',
  outgoingMessageBubble: 'div.message-out',
  incomingMessageBubble: 'div.message-in',
  messageCheckmarks: 'span[data-icon^="msg-"]',
  attachClip: 'div[title="Attach"], div[title="Adjuntar"]',
  attachImageInput: 'input[accept*="image"]',
} as const;
