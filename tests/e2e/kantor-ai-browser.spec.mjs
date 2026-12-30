import { test, expect } from '@playwright/test';

async function openOffice(page) {
  const response = await page.goto('/?autostart=1', { waitUntil: 'domcontentloaded' });
  expect(response, 'Aplikasi harus memberikan respons HTTP').not.toBeNull();
  expect(response.status(), 'Aplikasi tidak boleh merespons dengan HTTP error').toBeLessThan(400);

  await expect(page.locator('main[data-office-mode]')).toBeVisible({ timeout: 75_000 });
  await expect(page.getByRole('heading', { name: 'Kantor AI 3D' })).toBeVisible();
  await expect(page.getByTestId('office-3d-viewport')).toBeVisible();
  await expect(page.getByTestId('office-3d-viewport').locator('canvas')).toHaveCount(1, {
    timeout: 75_000,
  });
}

test.describe('Kantor AI 3D — simulasi pemakaian browser', () => {
  test('membuka kantor 3D dan menginisialisasi renderer WebGL', async ({ page }, testInfo) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await openOffice(page);

    const main = page.locator('main[data-office-mode]');
    await expect(main).toHaveAttribute('data-total-employees', '39');
    await expect(main).toHaveAttribute('data-floor-view', 'all');

    const canvas = page.getByTestId('office-3d-viewport').locator('canvas');
    const metrics = await canvas.evaluate((element) => {
      const gl = element.getContext('webgl2') || element.getContext('webgl');
      return {
        width: element.width,
        height: element.height,
        hasWebGL: Boolean(gl),
      };
    });

    expect(metrics.width).toBeGreaterThan(0);
    expect(metrics.height).toBeGreaterThan(0);
    expect(metrics.hasWebGL, 'Kanvas 3D harus memiliki konteks WebGL aktif').toBeTruthy();
    expect(pageErrors, 'Tidak boleh ada uncaught JavaScript errors saat startup').toEqual([]);

    await page.screenshot({
      path: testInfo.outputPath('kantor-ai-3d-initial.png'),
      fullPage: false,
    });
  });

  test('berpindah dari tampilan semua lantai ke lantai 2, 3, lalu kembali ke semua lantai', async ({
    page,
  }) => {
    await openOffice(page);
    const main = page.locator('main[data-office-mode]');

    await page.getByTestId('sidebar-floor-2').click();
    await expect(main).toHaveAttribute('data-floor-view', '2');
    await expect(main).toHaveAttribute('data-active-floor', '2');

    await page.getByTestId('sidebar-floor-3').click();
    await expect(main).toHaveAttribute('data-floor-view', '3');
    await expect(main).toHaveAttribute('data-active-floor', '3');

    await page.getByTestId('sidebar-floor-all').click();
    await expect(main).toHaveAttribute('data-floor-view', 'all');
  });

  test('membuka direktori agen dan menggunakan kolom pencarian', async ({ page }) => {
    await openOffice(page);

    await page.getByTestId('sidebar-nav-ai-agent').click();
    const roster = page.getByTestId('agent-roster-drawer');
    await expect(roster).toBeVisible();
    await expect(roster).toContainText('39 Karyawan AI');

    const search = roster.getByPlaceholder('Cari nama / jabatan...');
    await search.fill('SEO');
    await expect(search).toHaveValue('SEO');
    await expect(roster).toBeVisible();
  });

  test('membuka alur kerja masing-masing lantai tanpa menjalankan panggilan AI berbayar', async ({
    page,
  }) => {
    await openOffice(page);

    for (const floorId of [1, 2, 3]) {
      await page.getByTestId(`sidebar-nav-lantai-${floorId}`).click();
      const drawer = page.getByTestId(`floor-workflow-drawer-l${floorId}`);
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText(`Lantai ${floorId}`);
      await drawer.getByRole('button', { name: 'Tutup alur kerja lantai' }).click();
      await expect(drawer).toHaveCount(0);
    }
  });

  test('membuka Orkestrator Produksi dan menerima input prompt tanpa mengirim tugas', async ({
    page,
  }) => {
    await openOffice(page);

    await page.getByTestId('sidebar-nav-produksi-konten').click();
    const drawer = page.getByTestId('production-orchestrator-drawer');
    await expect(drawer).toBeVisible();

    const prompt = drawer.getByPlaceholder(/Contoh: Buatkan cerita lengkap/);
    await expect(prompt).toBeVisible();
    await prompt.fill('SIMULASI QA: buat rancangan storyboard kantor 3D, jangan kirim ke provider AI.');
    await expect(prompt).toHaveValue(
      'SIMULASI QA: buat rancangan storyboard kantor 3D, jangan kirim ke provider AI.'
    );
  });

  test('membuka pengaturan koneksi provider tanpa mengubah atau menyimpan API key', async ({
    page,
  }) => {
    await openOffice(page);

    await page.getByTestId('sidebar-nav-pengaturan').click();
    await expect(
      page.locator('[aria-label="Pengaturan Cloud AI: Gemini, OpenAI, dan ElevenLabs"]')
    ).toBeVisible();
  });

  test('kontrol supervisor Boss Friedrich dapat memulai dan menghentikan patroli', async ({
    page,
  }) => {
    await openOffice(page);

    await page.getByTestId('sidebar-boss-friedrich-btn').click();
    const panel = page.locator('[aria-label="Panel pengawasan Boss Friedrich"]');
    await expect(panel).toBeVisible();

    const start = panel.getByRole('button', { name: 'Mulai patroli otomatis' });
    const stop = panel.getByRole('button', { name: 'Hentikan patroli' });

    await expect(start).toBeEnabled();
    await expect(stop).toBeDisabled();

    await start.click();
    await expect(start).toBeDisabled();
    await expect(stop).toBeEnabled();

    await stop.click();
    await expect(start).toBeEnabled();
    await expect(stop).toBeDisabled();
  });

  test('antarmuka tetap dapat dibuka pada ukuran layar ponsel', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openOffice(page);

    await expect(page.getByTestId('office-3d-viewport')).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
    }));
    expect(
      dimensions.documentWidth,
      'Halaman tidak boleh melebar horizontal melebihi viewport ponsel'
    ).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
  });
});
