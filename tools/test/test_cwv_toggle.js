const puppeteer = require('puppeteer');

const base_url = process.env.TEST_BASE_URL || 'http://127.0.0.1:8080';

const test_cwv_toggle = async () => {
  console.log('\n--- Running CWV Button Bar Toggle Tests ---');
  let passes = 0;
  let failures = 0;

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const page = await browser.newPage();
    const url = `${base_url}/reports/techreport/tech?tech=WordPress`;

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await new Promise((resolve) => setTimeout(resolve, 800));

    // 1. Verify button bar exists, table wrapper positioned after bar, and histogram btn is enabled on overall
    const initialCheck = await page.evaluate(() => {
      const bar = document.querySelector('.cwv-button-bar');
      const tw = document.getElementById('good_cwv_timeseries-table-wrapper');
      const histBtn = document.getElementById('cwv-distribution-btn');
      if (!bar || !tw || !histBtn) return null;
      return {
        hasBar: !!bar,
        hasTw: !!tw,
        isTwAfterBar: !(bar.compareDocumentPosition(tw) & Node.DOCUMENT_POSITION_PRECEDING),
        isHistBtnEnabled: !histBtn.disabled && histBtn.getAttribute('aria-disabled') === null,
        isHistBtnVisible: !histBtn.classList.contains('hidden'),
      };
    });

    if (!initialCheck || !initialCheck.isTwAfterBar) {
      console.error('❌ [FAIL] CWV button bar or table wrapper not properly positioned');
      failures++;
    } else if (!initialCheck.isHistBtnEnabled || !initialCheck.isHistBtnVisible) {
      console.error('❌ [FAIL] Histogram button should be visible and enabled for overall metric', initialCheck);
      failures++;
    } else {
      console.log('✅ [PASS] Table wrapper positioned after .cwv-button-bar and histogram button enabled for overall');
      passes++;
    }

    // 2. Clicking "Show histogram" on overall opens panel with actionable empty-state metric picker
    const emptyStateCheck = await page.evaluate(() => {
      const histBtn = document.getElementById('cwv-distribution-btn');
      histBtn.click();
      const hist = document.getElementById('section-cwv_distribution');
      const empty = hist.querySelector('[data-slot="cwv-distribution-empty"]');
      const chart = document.getElementById('cwv_distribution-chart');
      const pickMetrics = [...hist.querySelectorAll('.cwv-metric-pick-btn')].map((b) => b.dataset.metric);
      return {
        histOpen: !hist.classList.contains('hidden'),
        btnText: histBtn.textContent.trim(),
        emptyVisible: empty && !empty.classList.contains('hidden'),
        chartHidden: chart && chart.classList.contains('hidden'),
        pickMetrics,
      };
    });

    const expectedMetrics = ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'];
    if (
      !emptyStateCheck.histOpen ||
      emptyStateCheck.btnText !== 'Hide histogram' ||
      !emptyStateCheck.emptyVisible ||
      !emptyStateCheck.chartHidden ||
      JSON.stringify(emptyStateCheck.pickMetrics) !== JSON.stringify(expectedMetrics)
    ) {
      console.error('❌ [FAIL] Empty state metric picker check failed:', emptyStateCheck);
      failures++;
    } else {
      console.log('✅ [PASS] Clicking Show histogram on overall opens actionable empty-state metric picker');
      passes++;
    }

    // 3. Clicking LCP in the empty-state picker selects LCP, hides empty state, shows chart, and updates title
    await page.evaluate(() => {
      const lcpPickBtn = document.querySelector('#section-cwv_distribution .cwv-metric-pick-btn[data-metric="LCP"]');
      lcpPickBtn?.click();
    });
    await new Promise((resolve) => setTimeout(resolve, 400));

    const pickLcpCheck = await page.evaluate(() => {
      const select = document.querySelector('select[data-controls="good_cwv_timeseries"]');
      const hist = document.getElementById('section-cwv_distribution');
      const empty = hist.querySelector('[data-slot="cwv-distribution-empty"]');
      const chart = document.getElementById('cwv_distribution-chart');
      const titleMetric = hist.querySelector('[data-slot="cwv-distribution-title-metric"]')?.textContent.trim();
      return {
        selectValue: select?.value,
        histOpen: !hist.classList.contains('hidden'),
        emptyHidden: empty?.classList.contains('hidden'),
        chartVisible: chart && !chart.classList.contains('hidden'),
        titleMetric,
      };
    });

    if (
      pickLcpCheck.selectValue !== 'LCP' ||
      !pickLcpCheck.histOpen ||
      !pickLcpCheck.emptyHidden ||
      !pickLcpCheck.chartVisible ||
      pickLcpCheck.titleMetric !== 'LCP'
    ) {
      console.error('❌ [FAIL] Clicking LCP metric picker button failed:', pickLcpCheck);
      failures++;
    } else {
      console.log('✅ [PASS] Clicking LCP in metric picker switches metric, hides empty state, and keeps histogram open');
      passes++;
    }

    // 4. Switching metric dropdown to overall_sn keeps histogram open with empty state; picking LCP selects LCP_sn
    await page.evaluate(() => {
      const select = document.querySelector('select[data-controls="good_cwv_timeseries"]');
      if (select) {
        select.value = 'overall_sn';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await new Promise((resolve) => setTimeout(resolve, 300));

    const snEmptyCheck = await page.evaluate(() => {
      const hist = document.getElementById('section-cwv_distribution');
      const empty = hist.querySelector('[data-slot="cwv-distribution-empty"]');
      const histOpenBeforePick = !hist.classList.contains('hidden');
      const emptyVisibleBeforePick = empty && !empty.classList.contains('hidden');
      const titleMetricBeforePick = hist.querySelector('[data-slot="cwv-distribution-title-metric"]')?.textContent.trim();
      const lcpPickBtn = hist.querySelector('.cwv-metric-pick-btn[data-metric="LCP"]');
      lcpPickBtn?.click();
      return {
        histOpenBeforePick,
        emptyVisibleBeforePick,
        titleMetricBeforePick,
        selectValueAfterPick: document.querySelector('select[data-controls="good_cwv_timeseries"]')?.value,
        emptyHiddenAfterPick: empty?.classList.contains('hidden'),
      };
    });

    if (
      !snEmptyCheck.histOpenBeforePick ||
      !snEmptyCheck.emptyVisibleBeforePick ||
      snEmptyCheck.titleMetricBeforePick !== 'Core Web Vitals' ||
      snEmptyCheck.selectValueAfterPick !== 'LCP_sn' ||
      !snEmptyCheck.emptyHiddenAfterPick
    ) {
      console.error('❌ [FAIL] overall_sn empty-state or _sn picker mapping failed:', snEmptyCheck);
      failures++;
    } else {
      console.log('✅ [PASS] Switching to overall_sn shows empty state and picker maps LCP -> LCP_sn');
      passes++;
    }

    // Reset: close histogram and switch metric to LCP for mutual-exclusion toggle tests
    await page.evaluate(() => {
      const histBtn = document.getElementById('cwv-distribution-btn');
      const hist = document.getElementById('section-cwv_distribution');
      if (hist && !hist.classList.contains('hidden')) {
        histBtn?.click();
      }
      const select = document.querySelector('select[data-controls="good_cwv_timeseries"]');
      if (select) {
        select.value = 'LCP';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    await new Promise((resolve) => setTimeout(resolve, 300));

    // Step 1: Click "Show table" -> table should show, others hidden
    const step1 = await page.evaluate(() => {
      const bar = document.querySelector('.cwv-button-bar');
      const tableBtn = bar.querySelector('.cwv-show-table-btn');
      tableBtn.click();
      const tw = document.getElementById('good_cwv_timeseries-table-wrapper');
      const geo = document.getElementById('section-geo_breakdown');
      const hist = document.getElementById('section-cwv_distribution');
      return {
        twHidden: tw.classList.contains('hidden'),
        geoHidden: geo.classList.contains('hidden'),
        histHidden: hist.classList.contains('hidden'),
        tableBtnText: tableBtn.textContent.trim(),
      };
    });

    if (!step1.twHidden && step1.geoHidden && step1.histHidden && step1.tableBtnText === 'Hide table') {
      console.log('✅ [PASS] Click Show table: table opened, button says "Hide table"');
      passes++;
    } else {
      console.error('❌ [FAIL] Click Show table failed:', step1);
      failures++;
    }

    // Step 2: Click "Show geographic breakdown" -> table hides, geo shows
    const step2 = await page.evaluate(() => {
      const geoBtn = document.getElementById('geo-breakdown-btn');
      geoBtn.click();
      const bar = document.querySelector('.cwv-button-bar');
      const tableBtn = bar.querySelector('.cwv-show-table-btn');
      const tw = document.getElementById('good_cwv_timeseries-table-wrapper');
      const geo = document.getElementById('section-geo_breakdown');
      const hist = document.getElementById('section-cwv_distribution');
      return {
        twHidden: tw.classList.contains('hidden'),
        geoHidden: geo.classList.contains('hidden'),
        histHidden: hist.classList.contains('hidden'),
        tableBtnText: tableBtn.textContent.trim(),
        geoBtnText: geoBtn.textContent.trim(),
      };
    });

    if (step2.twHidden && !step2.geoHidden && step2.histHidden && step2.tableBtnText === 'Show table' && step2.geoBtnText === 'Hide geographic breakdown') {
      console.log('✅ [PASS] Click Show geographic breakdown: table closed, geo breakdown opened');
      passes++;
    } else {
      console.error('❌ [FAIL] Click Show geographic breakdown failed:', step2);
      failures++;
    }

    // Step 3: Click "Show histogram" -> geo hides, histogram shows
    const step3 = await page.evaluate(() => {
      const histBtn = document.getElementById('cwv-distribution-btn');
      histBtn.click();
      const geoBtn = document.getElementById('geo-breakdown-btn');
      const tw = document.getElementById('good_cwv_timeseries-table-wrapper');
      const geo = document.getElementById('section-geo_breakdown');
      const hist = document.getElementById('section-cwv_distribution');
      return {
        twHidden: tw.classList.contains('hidden'),
        geoHidden: geo.classList.contains('hidden'),
        histHidden: hist.classList.contains('hidden'),
        geoBtnText: geoBtn.textContent.trim(),
        histBtnText: histBtn.textContent.trim(),
      };
    });

    if (step3.twHidden && step3.geoHidden && !step3.histHidden && step3.geoBtnText === 'Show geographic breakdown' && step3.histBtnText === 'Hide histogram') {
      console.log('✅ [PASS] Click Show histogram: geo breakdown closed, histogram opened');
      passes++;
    } else {
      console.error('❌ [FAIL] Click Show histogram failed:', step3);
      failures++;
    }

    // Step 4: Click "Hide histogram" -> all hidden
    const step4 = await page.evaluate(() => {
      const histBtn = document.getElementById('cwv-distribution-btn');
      histBtn.click();
      const tw = document.getElementById('good_cwv_timeseries-table-wrapper');
      const geo = document.getElementById('section-geo_breakdown');
      const hist = document.getElementById('section-cwv_distribution');
      return {
        twHidden: tw.classList.contains('hidden'),
        geoHidden: geo.classList.contains('hidden'),
        histHidden: hist.classList.contains('hidden'),
        histBtnText: histBtn.textContent.trim(),
      };
    });

    if (step4.twHidden && step4.geoHidden && step4.histHidden && step4.histBtnText === 'Show histogram') {
      console.log('✅ [PASS] Click Hide histogram: all panels hidden');
      passes++;
    } else {
      console.error('❌ [FAIL] Click Hide histogram failed:', step4);
      failures++;
    }

    await page.close();
  } finally {
    await browser.close();
  }

  console.log(`\nCWV Button Bar Toggle Tests: Passes: ${passes}, Failures: ${failures}`);
  if (failures > 0) {
    process.exitCode = failures;
  }
  return { passes, failures };
};

module.exports = {
  test_cwv_toggle,
};
