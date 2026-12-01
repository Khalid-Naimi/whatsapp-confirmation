// Asks Wasender every few minutes whether the WhatsApp session is still connected, and tells the team when it is not.
//  - an answer other than 'connected' (disconnected, need_scan, logged_out...) twice in a row (a short 'connecting'
//    after a restart is not an alarm) -> one alert by email only (WhatsApp is the thing that is down), repeated every
//    6 hours while it lasts;
//  - no answer / refused call (Wasender unreachable, wrong token) -> alert only after 3 checks in a row, so one dropped
//    request is not an alarm;
//  - back to 'connected' after an alert -> one WhatsApp notice.
// State is in memory: after a restart the first check starts from a clean slate. Never throws.
export const SESSION_CHECK_EVERY_MS = 5 * 60 * 1000;
export const UNKNOWN_BEFORE_ALERT = 3;

export class SessionWatch {
  constructor({ wasenderClient, alert, logger = console, unknownBeforeAlert = UNKNOWN_BEFORE_ALERT } = {}) {
    this.wasenderClient = wasenderClient;
    this.alert = alert;
    this.logger = logger;
    this.unknownBeforeAlert = unknownBeforeAlert;
    this.unknownInARow = 0;
    this.downInARow = 0;
    this.alerted = false;
    this.running = false;
  }

  async check() {
    if (this.running) {
      return { skipped: true };
    }
    this.running = true;
    try {
      let status;
      try {
        status = await this.wasenderClient.getSessionStatus();
      } catch (error) {
        return await this.onUnknown(error);
      }
      if (!status) {
        return await this.onUnknown(new Error('no status in the reply'));
      }
      this.unknownInARow = 0;
      if (status !== 'connected') {
        this.downInARow += 1;
      } else {
        this.downInARow = 0;
      }
      if (status === 'connected') {
        return await this.onConnected();
      }
      return await this.onDown(status);
    } catch (error) {
      this.logger.warn(`[session-watch] check failed: ${String(error?.message || error).slice(0, 120)}`);
      return { error: true };
    } finally {
      this.running = false;
    }
  }

  async onConnected() {
    if (this.alerted) {
      this.alerted = false;
      await this.alert({ key: 'wasender-session-back', level: 'warn', windowMs: 0, text: 'Rhymat: WhatsApp est de nouveau connecte. Les messages repartent.' });
    }
    return { status: 'connected' };
  }

  async onDown(status) {
    this.logger.warn(`[session-watch] WhatsApp session is not connected: status=${String(status).slice(0, 40)} (${this.downInARow} in a row)`);
    if (this.downInARow < 2) {
      return { status, alerted: false };
    }
    const outcome = await this.alert({
      key: 'wasender-session-down',
      level: 'critical',
      emailOnly: true,
      text: `Rhymat: WhatsApp est DECONNECTE (etat: ${String(status).slice(0, 40)}). Aucun message client ne part. Ouvrir Wasender et reconnecter la session (scanner le QR code).`
    });
    if (outcome?.delivered || outcome?.deduped) {
      this.alerted = true;
    }
    if (!outcome?.delivered && !outcome?.deduped) {
      this.logger.error('[session-watch] WhatsApp is disconnected and the alert email could not be sent (SMTP_HOST / SMTP_USER / SMTP_PASS missing or wrong?)');
    }
    return { status, alerted: Boolean(outcome?.delivered) };
  }

  async onUnknown(error) {
    this.unknownInARow += 1;
    this.logger.warn(`[session-watch] could not read the session status (${this.unknownInARow} in a row): ${String(error?.message || error).slice(0, 120)}`);
    if (this.unknownInARow < this.unknownBeforeAlert) {
      return { status: 'unknown', alerted: false };
    }
    const outcome = await this.alert({
      key: 'wasender-session-unknown',
      level: 'critical',
      emailOnly: true,
      text: 'Rhymat: impossible de verifier la session WhatsApp depuis 15 minutes (Wasender ne repond pas, ou le token est refuse). Verifier Wasender et WASENDER_API_TOKEN.'
    });
    if (outcome?.delivered || outcome?.deduped) {
      this.alerted = true;
    }
    return { status: 'unknown', alerted: Boolean(outcome?.delivered) };
  }
}
