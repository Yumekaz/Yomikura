import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

const locales = [
  ['en', 'English', 'Browser setup steps', 'Download Suwayomi', 'Updates', 'Downloads', 'Discover', 'Backup & Restore'],
  ['es', 'Español', 'Pasos de configuración en el navegador', 'Descargar Suwayomi', 'Novedades', 'Descargas', 'Descubrir', 'Copia de seguridad y restauración'],
  ['fr', 'Français', 'Configuration dans le navigateur', 'Télécharger Suwayomi', 'Mises à jour', 'Téléchargements', 'Découvrir', 'Sauvegarde et restauration'],
  ['de', 'Deutsch', 'Einrichtung im Browser', 'Suwayomi herunterladen', 'Updates', 'Downloads', 'Entdecken', 'Sichern und wiederherstellen'],
  ['pt', 'Português', 'Configuração no navegador', 'Baixar o Suwayomi', 'Atualizações', 'Downloads', 'Descobrir', 'Backup e restauração'],
  ['it', 'Italiano', 'Configurazione nel browser', 'Scarica Suwayomi', 'Aggiornamenti', 'Download', 'Scopri', 'Backup e ripristino'],
  ['ja', '日本語', 'ブラウザー版のセットアップ手順', 'Suwayomi をダウンロード', '更新履歴', 'ダウンロード', '見つける', 'バックアップと復元'],
  ['ru', 'Русский', 'Настройка в браузере', 'Скачать Suwayomi', 'Обновления', 'Загрузки', 'Поиск книг', 'Резервное копирование и восстановление'],
  ['zh', '中文', '浏览器设置步骤', '下载 Suwayomi', '更新', '下载', '发现', '备份与恢复'],
  ['ko', '한국어', '브라우저 설정 단계', 'Suwayomi 다운로드', '최신 업데이트', '다운로드', '찾아보기', '백업 및 복원'],
];

export async function verifyFullSetupLocales(page, origin, fixture) {
  const language = async (choice) => {
    await page.goto(origin + '/settings/appearance');
    await page.locator('#appearance-language').click();
    await page.getByRole('option', { name: choice, exact: true }).click();
  };
  const viewport = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 390, height: 880 });
  try {
    for (const [code, choice, guide, download, updates, downloads, discover, backups] of locales) {
      await language(choice);
      await expect(page.locator('html')).toHaveAttribute('lang', code);
      await page.goto(origin + '/setup');
      await expect(page.getByRole('navigation', { name: guide, exact: true })).toHaveAttribute('lang', code);
      await expect(page.getByRole('link', { name: download, exact: true })).toHaveAttribute('href', 'https://github.com/Suwayomi/Suwayomi-Server/releases/latest');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      for (const [route, heading] of [['/browse/sources', discover], ['/downloads', downloads], ['/settings/backup', backups], ['/updates', updates]]) {
        await page.goto(origin + route);
        await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
      }
      const update = page.getByRole('group', { name: `${fixture.book.title} · ${fixture.chapter.name}`, exact: true });
      await expect(update.locator('small')).toHaveText(await page.evaluate(({ time, locale }) => new Date(time).toLocaleDateString(locale), { time: fixture.fetchedAt, locale: code }));
    }
  } finally {
    await page.setViewportSize(viewport);
    await language('English');
  }
  return { allLocales: locales.map(([code]) => code), setupAndCoreHeadings: true, localizedDates: true, setupAt390px: true };
}
