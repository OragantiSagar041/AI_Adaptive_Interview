import React from 'react';
import axios from 'axios';
import { AlertTriangle } from 'lucide-react';

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Checks the backend to determine whether an email or uploaded resume already exists for a job.
 */
export async function checkDuplicateApplication({ apiBaseUrl, jobId, email, resumeFile }) {
  const trimmedEmail = (email || '').trim();
  const hasValidEmail = EMAIL_PATTERN.test(trimmedEmail);
  if (!jobId || (!hasValidEmail && !resumeFile)) {
    return null;
  }

  const payload = new FormData();
  if (hasValidEmail) payload.append('email', trimmedEmail);
  if (resumeFile) payload.append('resume_file', resumeFile);

  const res = await axios.post(
    `${apiBaseUrl}/api/public/jobs/${jobId}/check-duplicate`,
    payload,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  );
  return res.data?.exists ? res.data : null;
}

/**
 * Confirmation overlay displayed when a candidate already exists for the target job.
 */
export default function DuplicateApplicationPrompt({
  isOpen,
  existingApplication,
  submitting = false,
  onCancel,
  onProceed,
}) {
  if (!isOpen) return null;

  const existingSummary = [
    existingApplication?.name,
    existingApplication?.email,
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-app-title"
      onClick={() => !submitting && onCancel?.()}
    >
      <div
        className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-slate-100 p-6 animate-in fade-in zoom-in duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-[#4F46E5] flex items-center justify-center shrink-0">
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0">
            <h3
              id="duplicate-app-title"
              className="text-base font-extrabold text-slate-800 tracking-tight"
            >
              Existing Application Found
            </h3>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed font-medium">
              Candidate already exists with this email/resume. Do you want to update your existing application and proceed?
            </p>
            {existingSummary && (
              <div className="mt-3 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-xs font-semibold text-slate-600 truncate">
                Existing record: <span className="text-slate-800">{existingSummary}</span>
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm transition-colors disabled:opacity-60 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onProceed}
            className="px-6 py-2.5 rounded-xl bg-[#4F46E5] hover:bg-[#4338CA] text-white font-bold text-sm shadow-lg shadow-indigo-500/25 transition-all disabled:opacity-70 flex items-center gap-2 cursor-pointer"
          >
            {submitting && (
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            )}
            {submitting ? 'Updating...' : 'Proceed'}
          </button>
        </div>
      </div>
    </div>
  );
}
