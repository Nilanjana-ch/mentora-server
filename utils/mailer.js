import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
dotenv.config();

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_APP_PASSWORD,
  },
});

export async function sendSupervisionReminder(teacherEmail, teacherName, projects) {
  const projectListHtml = projects
    .map(
      (p) => `
      <div style="margin-bottom:16px;padding:12px;border:1px solid #e5e7eb;border-radius:8px;">
        <p style="margin:0 0 6px;font-weight:600;">${p.postTitle}</p>
        <ul style="margin:0;padding-left:18px;">
          ${p.students.map((s) => `<li>${s.studentName} (${s.studentEmail})</li>`).join('')}
        </ul>
      </div>`
    )
    .join('');

  await transporter.sendMail({
    from: `"Mentora" <${process.env.EMAIL_USER}>`,
    to: teacherEmail,
    subject: 'Mentora — Your Supervised Students Reminder',
    html: `
      <div style="font-family:sans-serif;max-width:500px;">
        <h2>Hi ${teacherName},</h2>
        <p>Here's a reminder of the students currently working under your supervision:</p>
        ${projectListHtml}
        <p style="color:#666;font-size:13px;">— Mentora</p>
      </div>
    `,
  });
}
// user-er deya text (naam, project title) HTML-e boshanor age safe kora
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

export async function sendDigestEmail(to, name, { projects = [], pendingCount = 0 }) {
  const projectsHtml = projects.length
    ? projects
        .map(
          (p) => `
      <div style="margin-bottom:16px;padding:12px;border:1px solid #e5e7eb;border-radius:8px;">
        <p style="margin:0 0 6px;font-weight:600;">${esc(p.postTitle)}</p>
        <ul style="margin:0;padding-left:18px;">
          ${p.students.map((s) => `<li>${esc(s.studentName)} (${esc(s.studentEmail)})</li>`).join('')}
        </ul>
      </div>`
        )
        .join('')
    : `<p style="color:#666;">No supervised students yet.</p>`;

  await transporter.sendMail({
    from: `"Mentora" <${process.env.EMAIL_USER}>`,
    to,
    subject: 'Mentora — Your Digest',
    html: `
      <div style="font-family:sans-serif;max-width:500px;">
        <h2>Hi ${esc(name)},</h2>
        <p>You have <b>${pendingCount}</b> pending request${pendingCount === 1 ? '' : 's'} waiting for your response.</p>
        <h3 style="margin-bottom:8px;">Your supervised students</h3>
        ${projectsHtml}
        <p style="color:#666;font-size:13px;">You can change how often you get this email from your Mentora profile. — Mentora</p>
      </div>
    `,
  });
}

export async function sendMessageEmail(to, toName, fromName, text) {
  if (process.env.NODE_ENV === 'test') return; // test-e real mail jabe na
  const preview = String(text).slice(0, 200);
  const url = process.env.FRONTEND_URL || 'http://localhost:3000';
  await transporter.sendMail({
    from: `"Mentora" <${process.env.EMAIL_USER}>`,
    to,
    subject: `Mentora — New message from ${fromName}`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:520px">
        <h2 style="color:#6d28d9">New message on Mentora</h2>
        <p>Hi ${esc(toName)}, <b>${esc(fromName)}</b> sent you a message:</p>
        <blockquote style="border-left:4px solid #6d28d9;margin:12px 0;padding:8px 14px;background:#f5f3ff">
          ${esc(preview)}
        </blockquote>
        <p><a href="${url}">Open Mentora</a> to reply.</p>
      </div>`,
  });
}