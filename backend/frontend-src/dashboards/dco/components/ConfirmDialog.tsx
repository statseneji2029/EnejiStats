/** ConfirmDialog — replaces browser confirm()/prompt() with an accessible dialog. */
import { useState } from 'preact/hooks';
import ModalDrawer from './ModalDrawer';

export interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  icon?: string;
  danger?: boolean;
  /** When set, the dialog collects a reason and passes it to onConfirm. */
  reasonLabel?: string;
  reasonRequired?: boolean;
  /** Shortest reason accepted; the confirm button stays off until it is reached. */
  reasonMinLength?: number;
  reasonPlaceholder?: string;
  busy?: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

export default function ConfirmDialog({ title, message, confirmLabel, icon = 'fa-circle-question', danger, reasonLabel, reasonRequired, reasonMinLength = 0, reasonPlaceholder, busy, onConfirm, onCancel }: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const length = reason.trim().length;
  const short = !!reasonLabel && !!reasonRequired && (length === 0 || length < reasonMinLength);
  const blocked = busy || short;
  return (
    <ModalDrawer title={<><i class={`fas ${icon}`} aria-hidden="true"></i> {title}</>} onClose={onCancel} width={480} labelId="dc-confirm-title">
      <p class="confirm-dialog__message">{message}</p>
      {reasonLabel ? (
        <div class="form-group">
          <label for="dc-confirm-reason">{reasonLabel}{reasonRequired ? '' : ' (optional)'}</label>
          <textarea id="dc-confirm-reason" class="dc-textarea" rows={3} value={reason} maxLength={500} placeholder={reasonPlaceholder} required={reasonRequired} aria-describedby={reasonMinLength ? 'dc-confirm-reason-hint' : undefined} data-autofocus onInput={(event) => setReason(event.currentTarget.value)}></textarea>
          {reasonMinLength ? <p id="dc-confirm-reason-hint" class="confirm-dialog__hint">{short ? `Write at least ${reasonMinLength} characters (${length}/${reasonMinLength}).` : 'Thank you — you can now confirm.'}</p> : null}
        </div>
      ) : null}
      <div class="btn-row">
        <button type="button" class="btn btn-outline" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" class={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={blocked} onClick={() => onConfirm(reason.trim())}>
          {busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Working…</> : confirmLabel}
        </button>
      </div>
    </ModalDrawer>
  );
}
