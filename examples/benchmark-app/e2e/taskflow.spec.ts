import { test, expect } from 'playpress';

test.describe('TaskFlow E2E (Playwright TypeScript)', { tag: ['@benchmark', '@ts'] }, () => {
  test.beforeEach(async ({ page }) => {
    const res = await page.request.post('http://127.0.0.1:4173/api/reset');
    expect(res.ok()).toBeTruthy();
    await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
  });

  async function login(page: import('@playwright/test').Page, email: string, password: string) {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Clave').fill(password);
    await page.getByRole('button', { name: 'Entrar' }).click();
  }

  const invalidCases = [
    { caso: 'email vacio', email: '', clave: '1234', error: 'Email obligatorio' },
    { caso: 'clave corta', email: 'qa@empresa.com', clave: '12', error: 'Clave muy corta' },
  ];

  for (const row of invalidCases) {
    test(`Validacion de login (${row.caso})`, async ({ page }) => {
      await login(page, row.email, row.clave);
      await expect(page.getByText(row.error)).toBeVisible();
    });
  }

  test('CRUD completo de tareas (crear, verificar y eliminar fila especifica)', async ({ page }) => {
    await login(page, 'ana@empresa.com', 'secreto123');
    await expect(page.getByText('Hola ana@empresa.com')).toBeVisible();

    await page.getByLabel('Titulo').fill('Auditar pagos Q4');
    await page.getByLabel('Categoria').selectOption({ label: 'Finanzas' });
    await page.getByLabel('Urgente').check();
    await page.getByRole('button', { name: 'Agregar tarea' }).click();

    await expect(page.getByText('Auditar pagos Q4 [URGENTE]')).toBeVisible();

    page.once('dialog', async (dialog) => {
      await dialog.accept();
    });
    const targetRow = page.locator('tr').filter({ hasText: 'Auditar pagos Q4' });
    await targetRow.getByRole('button', { name: 'Eliminar' }).click();

    await expect(page.getByText('Auditar pagos Q4')).toHaveCount(0);
  });

  test('Cerrar sesion devuelve al login', async ({ page }) => {
    await login(page, 'ana@empresa.com', 'secreto123');
    await expect(page.getByText('Hola ana@empresa.com')).toBeVisible();
    await page.getByRole('button', { name: 'Salir' }).click();
    await expect(page.getByText('Iniciar sesion')).toBeVisible();
  });
});
