import { test as base, expect } from '@playwright/test';
import type { Page, Locator } from '@playwright/test';

/**
 * UiClient: DSL generico inspirado en la ergonomia de Cypress (cy.get().click()...)
 * pero construido sobre Playwright, asi que nunca perdemos sus capacidades reales:
 * auto-wait, multi-browser, trazas, red interceptable, etc.
 *
 * No es especifico de ningun sitio: sirve igual para WhatsApp Web que para
 * un formulario cualquiera. Cada comando se registra como test.step() para
 * aparecer legible en el reporter y en el trace viewer de Playwright.
 */
export class UiClient {
  constructor(public readonly page: Page) {}

  /** Escape hatch: acceso directo a Playwright si el DSL no cubre algo todavia. */
  get raw(): Page {
    return this.page;
  }

  get(selector: string): Locator {
    return this.page.locator(selector);
  }

  async visit(url: string): Promise<this> {
    return base.step(`ui.visit("${url}")`, async () => {
      await this.page.goto(url, { waitUntil: 'domcontentloaded' });
      return this;
    });
  }

  async click(selector: string): Promise<this> {
    return base.step(`ui.click("${selector}")`, async () => {
      await this.get(selector).click();
      return this;
    });
  }

  async type(selector: string, text: string): Promise<this> {
    return base.step(`ui.type("${selector}", "${text}")`, async () => {
      await this.get(selector).fill(text);
      return this;
    });
  }

  async check(selector: string): Promise<this> {
    return base.step(`ui.check("${selector}")`, async () => {
      await this.get(selector).check();
      return this;
    });
  }

  async selectOption(selector: string, value: string): Promise<this> {
    return base.step(`ui.selectOption("${selector}", "${value}")`, async () => {
      await this.get(selector).selectOption(value);
      return this;
    });
  }

  async waitForVisible(selector: string, timeoutMs = 15_000): Promise<this> {
    return base.step(`ui.waitForVisible("${selector}")`, async () => {
      await this.get(selector).waitFor({ state: 'visible', timeout: timeoutMs });
      return this;
    });
  }

  async shouldContainText(selector: string, text: string | RegExp): Promise<this> {
    return base.step(`ui.shouldContainText("${selector}")`, async () => {
      await expect(this.get(selector)).toContainText(text);
      return this;
    });
  }
}
