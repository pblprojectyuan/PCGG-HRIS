// Keeps the Philippine holiday calendar generated for the current year and the
// next two. Runs once on start and then periodically, so a new year is picked
// up automatically without anyone adding holidays by hand.
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

function createHolidayCalendarSync(holidayService, { intervalMs = SIX_HOURS_MS, logger = console } = {}) {
  let timer = null;

  async function run() {
    try {
      const { years, inserted } = await holidayService.ensureCalendar();
      if (inserted > 0) {
        logger.log(`[Holidays] Generated ${inserted} Philippine holidays for ${years.join(', ')}.`);
      }
    } catch (err) {
      logger.error('[Holidays] Calendar sync failed:', err.message);
    }
  }

  function start() {
    if (timer) return;
    run();
    timer = setInterval(run, intervalMs);
    if (timer.unref) timer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { start, stop, run };
}

module.exports = { createHolidayCalendarSync };
