import { test as base } from '@playwright/test';
import type { Locator } from '@playwright/test';
import type { UiClient } from 'playpress';
import { selectors } from './selectors';

/**
 * Comandos especificos del dominio "WhatsApp Web", construidos ENCIMA del
 * DSL generico (UiClient), no en paralelo a el. Cualquier plugin futuro
 * (otro servicio, otra app) deberia seguir este mismo patron de composicion.
 */
export class WhatsAppClient {
  constructor(private readonly ui: UiClient) {}

  async openChat(name: string): Promise<this> {
    return base.step(`whatsapp.openChat("${name}")`, async () => {
      await this.ui.click(selectors.searchBox);
      await this.ui.type(selectors.searchBox, name);
      await this.ui.raw.getByText(name, { exact: false }).first().click();
      return this;
    });
  }

  async sendMessage(text: string): Promise<this> {
    return base.step(`whatsapp.sendMessage("${text}")`, async () => {
      await this.ui.type(selectors.messageInput, text);
      await this.ui.get(selectors.messageInput).press('Enter');
      return this;
    });
  }

  async sendMessageTo(chat: string, text: string): Promise<this> {
    return base.step(`whatsapp.sendMessageTo("${chat}", "${text}")`, async () => {
      await this.openChat(chat);
      await this.sendMessage(text);
      return this;
    });
  }

  async waitForIncomingMessage(matcher: string | RegExp, timeoutMs = 15_000): Promise<Locator> {
    return base.step(`whatsapp.waitForIncomingMessage(${matcher})`, async () => {
      const bubble = this.ui.get(selectors.incomingMessageBubble).filter({ hasText: matcher }).last();
      await bubble.waitFor({ state: 'visible', timeout: timeoutMs });
      return bubble;
    });
  }

  async waitForDelivered(timeoutMs = 15_000): Promise<void> {
    return base.step('whatsapp.waitForDelivered()', async () => {
      const lastOutgoing = this.ui.get(selectors.outgoingMessageBubble).last();
      await lastOutgoing.locator(selectors.messageCheckmarks).waitFor({ state: 'visible', timeout: timeoutMs });
    });
  }

  async attachFile(filePath: string): Promise<this> {
    return base.step(`whatsapp.attachFile("${filePath}")`, async () => {
      await this.ui.click(selectors.attachClip);
      await this.ui.get(selectors.attachImageInput).setInputFiles(filePath);
      await this.ui.click(selectors.sendButton);
      return this;
    });
  }
}
