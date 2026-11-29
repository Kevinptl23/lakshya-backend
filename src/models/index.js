// Central export of all models. Import from here: `import { Student, Result } from '../models/index.js'`

// Auth & staff
import Role from './auth/role.model.js';
import StaffUser from './auth/staffUser.model.js';
import LoginSession from './auth/loginSession.model.js';
import LoginLog from './auth/loginLog.model.js';
import AuditLog from './auth/auditLog.model.js';
import VerificationCode from './auth/verificationCode.model.js';

// Website content (CMS)
import SiteSettings from './cms/siteSettings.model.js';
import Page from './cms/page.model.js';
import Menu from './cms/menu.model.js';
import Banner from './cms/banner.model.js';
import UrlRedirect from './cms/urlRedirect.model.js';
import Post from './cms/post.model.js';
import CalendarEvent from './cms/calendarEvent.model.js';
import GalleryAlbum from './cms/galleryAlbum.model.js';
import GalleryItem from './cms/galleryItem.model.js';
import UploadedFile from './cms/uploadedFile.model.js';
import TeamMember from './cms/teamMember.model.js';
import PublicDisclosure from './cms/publicDisclosure.model.js';
import Job from './cms/job.model.js';
import JobApplication from './cms/jobApplication.model.js';
import Inquiry from './cms/inquiry.model.js';
import Subscriber from './cms/subscriber.model.js';

// Academics & students
import AcademicYear from './academics/academicYear.model.js';
import SchoolClass from './academics/schoolClass.model.js';
import Student from './academics/student.model.js';
import Exam from './academics/exam.model.js';
import Result from './academics/result.model.js';
import LeavingCertificate from './academics/leavingCertificate.model.js';
import DownloadLog from './academics/downloadLog.model.js';
import SequenceCounter from './academics/sequenceCounter.model.js';
import ImportJob from './academics/importJob.model.js';

// Alumni
import Alumni from './alumni/alumni.model.js';
import AlumniEvent from './alumni/alumniEvent.model.js';
import AlumniEventRegistration from './alumni/alumniEventRegistration.model.js';
import AlumniStory from './alumni/alumniStory.model.js';
import AlumniSupportInterest from './alumni/alumniSupportInterest.model.js';

// Communication (email)
import EmailTemplate from './communication/emailTemplate.model.js';
import EmailLog from './communication/emailLog.model.js';
import EmailCampaign from './communication/emailCampaign.model.js';
import EmailSuppression from './communication/emailSuppression.model.js';
import EmailThread from './communication/emailThread.model.js';

// Appointments
import AppointmentHost from './appointments/appointmentHost.model.js';
import AppointmentBlockedTime from './appointments/appointmentBlockedTime.model.js';
import Appointment from './appointments/appointment.model.js';

export const models = {
  Role,
  StaffUser,
  LoginSession,
  LoginLog,
  AuditLog,
  VerificationCode,
  SiteSettings,
  Page,
  Menu,
  Banner,
  UrlRedirect,
  Post,
  CalendarEvent,
  GalleryAlbum,
  GalleryItem,
  UploadedFile,
  TeamMember,
  PublicDisclosure,
  Job,
  JobApplication,
  Inquiry,
  Subscriber,
  AcademicYear,
  SchoolClass,
  Student,
  Exam,
  Result,
  LeavingCertificate,
  DownloadLog,
  SequenceCounter,
  ImportJob,
  Alumni,
  AlumniEvent,
  AlumniEventRegistration,
  AlumniStory,
  AlumniSupportInterest,
  EmailTemplate,
  EmailLog,
  EmailCampaign,
  EmailSuppression,
  EmailThread,
  AppointmentHost,
  AppointmentBlockedTime,
  Appointment,
};

/**
 * Create/update indexes for every model. Run from a migration script in production
 * (with mongoose `autoIndex: false`), e.g. `node scripts/sync-indexes.js`.
 */
export async function syncAllIndexes(logger = console) {
  for (const [name, model] of Object.entries(models)) {
    const dropped = await model.syncIndexes();
    if (dropped.length) logger.info?.(`[indexes] ${name}: dropped ${dropped.join(', ')}`);
  }
}

export {
  Role,
  StaffUser,
  LoginSession,
  LoginLog,
  AuditLog,
  VerificationCode,
  SiteSettings,
  Page,
  Menu,
  Banner,
  UrlRedirect,
  Post,
  CalendarEvent,
  GalleryAlbum,
  GalleryItem,
  UploadedFile,
  TeamMember,
  PublicDisclosure,
  Job,
  JobApplication,
  Inquiry,
  Subscriber,
  AcademicYear,
  SchoolClass,
  Student,
  Exam,
  Result,
  LeavingCertificate,
  DownloadLog,
  SequenceCounter,
  ImportJob,
  Alumni,
  AlumniEvent,
  AlumniEventRegistration,
  AlumniStory,
  AlumniSupportInterest,
  EmailTemplate,
  EmailLog,
  EmailCampaign,
  EmailSuppression,
  EmailThread,
  AppointmentHost,
  AppointmentBlockedTime,
  Appointment,
};
