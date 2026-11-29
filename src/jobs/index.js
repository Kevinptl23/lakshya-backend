// Every background job is registered here, once.
// Imported by the API (src/app.js) and by the worker (src/worker.js).
import { defineJob } from '../lib/queue.js';
import { deliverEmail, EMAIL_ATTEMPTS } from '../modules/communication/email.service.js';
import { createImageVariants } from '../modules/media/file.service.js';
import { runImport } from '../modules/imports/import.service.js';
import { afterResultsPublished } from '../modules/results/results.service.js';
import { generateResultDocument } from '../modules/results/results.document.js';
import { generateLcDocument } from '../modules/certificates/certificates.document.js';
import { runCampaign } from '../modules/communication/campaigns.service.js';
import { sendReminder } from '../modules/appointments/appointments.notify.js';
import { createBackup, cleanup } from '../modules/system/backup.service.js';

defineJob('email.send', deliverEmail, { attempts: EMAIL_ATTEMPTS });
defineJob('file.variants', createImageVariants, { attempts: 2 });
defineJob('import.run', runImport, { attempts: 1 }); // an import never runs twice
defineJob('results.published', afterResultsPublished, { attempts: 3 }); // safe to repeat: emails have idempotency keys
defineJob('results.pdf', generateResultDocument, { attempts: 3 });
defineJob('lc.pdf', generateLcDocument, { attempts: 3 });
defineJob('campaign.send', runCampaign, { attempts: 3 }); // safe to repeat: one email per address per campaign
defineJob('appointment.reminder', sendReminder, { attempts: 3 });
defineJob('system.backup', createBackup, { attempts: 2 });
defineJob('system.cleanup', cleanup, { attempts: 1 });
