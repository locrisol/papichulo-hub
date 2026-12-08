import { numberField } from '@/lib/numberInput'
import LockedField from '@/components/ui/LockedField'
import { linkableUsers } from '@/lib/team'
import { roleLabel } from '@/lib/access'
import { todayISO, fullDate } from '@/lib/dates'
import { WORK_PERMISSIONS, permissionFor, FOOD_SAFETY_LEVELS, expiryFrom } from '@/lib/workRules'
import {
    modalFooter, labelClass, fieldClass, askField, hintClass, primaryButton, secondaryButton, checkbox, checkRow,
    goodNote,
} from '@/lib/controlStyles'
import ModalSection from '@/components/ui/ModalSection'
import ErrorBanner from '@/components/ui/ErrorBanner'

// The add and edit form for a person.
//
// It holds no state of its own. The page owns the values and passes them down,
// the same arrangement ProductForm and InvoiceForm use.
export default function EmployeeForm({
    note,
    formData,
    onChange,
    onSubmit,
    onCancel,
    submitLabel,
    saving,
    problem,
    positions,
    users,
    employees,
    editingId,
    onNewPermission,
    onKeepRenewal,
}) {

    const available = linkableUsers(users, employees, editingId)

    // The old permission, while New permission arrived is pressed and not yet
    // saved. See newPermissionArrived.
    const done = formData.renewalDone
    const needsExpiry = permissionFor(formData.workPermission).expires

    return (
        <form onSubmit={onSubmit}>
            <ModalSection title="Who they are">
            <div className="mb-3">
                <label className={labelClass}>Name</label>
                <LockedField label="Name" value={formData.fullName}>
                    <input
                        type="text"
                        value={formData.fullName}
                        onChange={e => onChange('fullName', e.target.value)}
                        className={fieldClass}
                        placeholder="Full name"
                        autoFocus
                    />
                    <p className={hintClass}>As it should read on the roster.</p>
                </LockedField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <div>
                    <label className={labelClass}>Position</label>
                    <LockedField label="Position" value={formData.positionId}
                        display={positions.find(p => p.id === formData.positionId)?.name}>
                        <select
                            value={formData.positionId}
                            onChange={e => onChange('positionId', e.target.value)}
                            className={fieldClass}
                        >
                            <option value="">Not set</option>
                            {positions.map(p => (
                                <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                        </select>
                    </LockedField>
                </div>
                <div>
                    <label className={labelClass}>Cost per hour</label>
                    <LockedField label="Cost per hour" value={formData.hourlyRate}>
                        <input
                            {...numberField({
                                value: formData.hourlyRate,
                                onChange: v => onChange('hourlyRate', v),
                            })}
                            className={`${fieldClass} text-right`}
                            placeholder="0.00"
                        />
                    </LockedField>
                    <p className={hintClass}>
                        Only ever used to total up what a week costs. Never shown to staff.
                    </p>
                </div>
            </div>

            {/* One across on a phone now. A date box needs about 140px to show
                a whole date, and a locked one needs the Edit beside it as well,
                which does not fit in half a phone: the first day came out as
                "01/C". Two across from the small breakpoint up, where it does. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <div>
                    <label className={labelClass}>First day</label>
                    <LockedField label="First day" value={formData.startedOn}
                        display={fullDate(formData.startedOn)}>
                        <input
                            type="date"
                            value={formData.startedOn}
                            onChange={e => onChange('startedOn', e.target.value)}
                            className={fieldClass}
                        />
                    </LockedField>
                </div>
                <div>
                    <label className={labelClass}>Last day</label>
                    <LockedField label="Last day" value={formData.endedOn}
                        display={fullDate(formData.endedOn)}>
                        <input
                            type="date"
                            value={formData.endedOn}
                            onChange={e => onChange('endedOn', e.target.value)}
                            className={fieldClass}
                        />
                    </LockedField>
                    <p className={hintClass}>
                        Leave empty while they still work here.
                    </p>
                </div>
            </div>

            {/* On the team, doing shifts and being paid for them, but not
                hired. It changes one thing and it is worth saying which, or it
                reads as a label somebody might set and forget: food safety
                training stops being asked for, and the weekly report names them
                as on trial rather than as a gap. A work permit is still asked
                for from the first day, because working without one is the same
                offence either way. */}
            <label className={`${checkRow} mb-3`}>
                <input
                    type="checkbox"
                    checked={!!formData.onTrial}
                    onChange={e => onChange('onTrial', e.target.checked)}
                    className={checkbox}
                />
                <span>
                    <span className="block text-sm font-semibold text-gray-900">On trial</span>
                    <span className="block text-xs text-muted">
                        While this is on, food safety training is not needed and the weekly report shows
                        them as on trial. Everything else is still needed, including a work permit. Untick
                        it when they are hired.
                    </span>
                </span>
            </label>

            <div className="mb-3">
                <label className={labelClass}>Account</label>
                <LockedField label="Account" value={formData.userId}
                    display={users.find(u => u.id === formData.userId)?.full_name}>
                    <select
                        value={formData.userId}
                        onChange={e => onChange('userId', e.target.value)}
                        className={fieldClass}
                    >
                        <option value="">No account</option>
                        {available.map(u => (
                            <option key={u.id} value={u.id}>
                                {u.full_name} ({roleLabel(u.role)})
                            </option>
                        ))}
                    </select>
                </LockedField>
                <p className={hintClass}>
                    Only if they sign in to the Hub. Someone on trial does not need one. Linking an
                    account lets them see their own shifts.
                </p>
            </div>

            {/* Right to work.

                Only the stamp and the date it runs out. No nationality, no
                document numbers, nothing scanned. That is everything the hour
                rules need and none of what we would then have to protect.

                The date of birth is here for one reason: under 18s have their
                own limits and the roster cannot apply them without it. */}
            </ModalSection>

            <ModalSection
                title="Right to work"
                description="Only the stamp and the date it expires. Nothing else is needed."
            >

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                    <div>
                        <label className={labelClass}>Date of birth</label>
                        <LockedField label="Date of birth" value={formData.dateOfBirth}
                            display={fullDate(formData.dateOfBirth)}>
                            <input
                                type="date"
                                value={formData.dateOfBirth}
                                max={todayISO()}
                                onChange={e => onChange('dateOfBirth', e.target.value)}
                                className={fieldClass}
                            />
                        </LockedField>
                        {/* Said here rather than only at the bottom with the
                            thing that stops the save. An age that is wrong is
                            wrong about this box, and the answer is in it. */}
                        {note ? (
                            <p className="text-xs text-amber-700 mt-1">{note}</p>
                        ) : (
                            <p className={hintClass}>
                                Only used to apply the under 18 limits. Leave empty otherwise.
                            </p>
                        )}
                    </div>
                    <div>
                        {/* Open, still on the old stamp, while a new permission
                            is being put in. It usually stays the same; when it
                            does not, this is where it changes. Back behind its
                            lock after Not yet, since a locked field decides when
                            it first appears and this one appears again. */}
                        {done ? (
                            <>
                                <label htmlFor="new-permission-stamp" className={labelClass}>Permission</label>
                                <select
                                    id="new-permission-stamp"
                                    value={formData.workPermission}
                                    onChange={e => onChange('workPermission', e.target.value)}
                                    className={fieldClass}
                                >
                                    {WORK_PERMISSIONS.map(p => (
                                        <option key={p.value} value={p.value}>{p.label}</option>
                                    ))}
                                </select>
                                <p className={hintClass}>
                                    {formData.workPermission === done.permission
                                        ? 'Leave it unless the new permission has a different stamp.'
                                        : `Was ${permissionFor(done.permission).label}.`}
                                </p>
                            </>
                        ) : (
                            <>
                                <label className={labelClass}>Permission</label>
                                <LockedField label="Permission" value={formData.workPermission}
                                    display={permissionFor(formData.workPermission).label}>
                                    <select
                                        value={formData.workPermission}
                                        onChange={e => onChange('workPermission', e.target.value)}
                                        className={fieldClass}
                                    >
                                        {WORK_PERMISSIONS.map(p => (
                                            <option key={p.value} value={p.value}>{p.label}</option>
                                        ))}
                                    </select>
                                </LockedField>
                            </>
                        )}
                        {permissionFor(formData.workPermission).term !== null && (
                            <p className="text-xs text-amber-700 mt-1">
                                {permissionFor(formData.workPermission).term} hours a week in term time,
                                {' '}{permissionFor(formData.workPermission).holiday} in the holiday periods.
                                By default, going over it stops the week being published.
                            </p>
                        )}
                    </div>
                </div>

                {/* The new permission's expiry goes where the old one was, open
                    and waiting, rather than in a second date box further down.
                    One expiry on the form at a time. */}
                {done ? (
                    <div className="mb-1">
                        <label htmlFor="new-permission-expires" className={labelClass}>
                            New permission expires
                        </label>
                        <input
                            id="new-permission-expires"
                            type="date"
                            value={formData.workPermissionExpires}
                            min={done.expires || undefined}
                            onChange={e => onChange('workPermissionExpires', e.target.value)}
                            autoFocus
                            className={needsExpiry ? askField : fieldClass}
                        />
                        {(done.expires || !needsExpiry) && (
                            <p className={hintClass}>
                                {needsExpiry
                                    ? `The old one ran to ${fullDate(done.expires)}.`
                                    : 'Not needed for a permission with no restriction.'}
                            </p>
                        )}
                    </div>
                ) : (
                    <div className="mb-1">
                        <label className={labelClass}>Permission expires</label>
                        <LockedField label="Permission expiry" value={formData.workPermissionExpires}
                            display={fullDate(formData.workPermissionExpires)}>
                            <input
                                type="date"
                                value={formData.workPermissionExpires}
                                onChange={e => onChange('workPermissionExpires', e.target.value)}
                                className={fieldClass}
                            />
                        </LockedField>
                        <p className={hintClass}>
                            The roster warns two months before it expires. Once it has expired, it stops the
                            week being published, unless they applied to renew before then.
                        </p>
                    </div>
                )}

                {/* Only shown once there is an expiry to be waiting on, since
                    without one it is a date about nothing.

                    The date matters rather than a tick: the grace period only
                    applies where the renewal went in before the permission ran
                    out, so the app has to know which came first.

                    Not while a new permission is being put in. The renewal is
                    the thing coming off, and the box would open empty the moment
                    the new expiry was typed, then stay open after Not yet with
                    the old date back in it, because a locked field decides once,
                    when it first appears. */}
                {formData.workPermissionExpires && !done && (
                    <div className="mb-1 mt-4">
                        <label className={labelClass}>Renewal applied for on</label>
                        <LockedField label="Renewal date" value={formData.permissionRenewalApplied}
                            display={fullDate(formData.permissionRenewalApplied)}>
                            <input
                                type="date"
                                value={formData.permissionRenewalApplied || ''}
                                onChange={e => onChange('permissionRenewalApplied', e.target.value)}
                                className={fieldClass}
                            />
                        </LockedField>
                        <p className={hintClass}>
                            Someone who applied before their permission expired may keep working
                            while it is processed. Leave it empty if they have not applied.
                        </p>
                    </div>
                )}

                {/* The OREG number off the application receipt. It is what an
                    employer is asked to have on file, and the roster puts it in
                    the warning so it is to hand where the question gets asked
                    rather than in a folder in the office. */}
                {formData.permissionRenewalApplied && (
                    <div className="mb-1 mt-4">
                        <label className={labelClass}>Application reference</label>
                        <LockedField label="Application reference" value={formData.permissionRenewalReference}>
                            <input
                                type="text"
                                value={formData.permissionRenewalReference || ''}
                                onChange={e => onChange('permissionRenewalReference', e.target.value)}
                                placeholder="OREG number"
                                className={fieldClass}
                            />
                            <p className={hintClass}>Off the receipt they were given.</p>
                        </LockedField>
                    </div>
                )}

                {/* The renewal's own ending. Offered only on a record that had a
                    renewal when it was opened (the page passes onNewPermission
                    then and not otherwise), so a renewal date typed a moment ago
                    is not offered as already come through. */}
                {onNewPermission && !done && formData.permissionRenewalApplied && (
                    <div className="mt-4 rounded-lg border border-border bg-app-bg p-3 flex flex-wrap items-center gap-3">
                        <p className="flex-1 min-w-[12rem] text-sm text-gray-800">
                            When their new permission comes, press this, type its expiry and check the
                            stamp. The renewal date and the OREG number come off in the same save.
                        </p>
                        <button type="button" onClick={onNewPermission} className={secondaryButton}>
                            New permission arrived
                        </button>
                    </div>
                )}

                {done && (
                    <div className={`${goodNote} mt-4 flex flex-wrap items-center gap-3`}>
                        <p className="flex-1 min-w-[12rem]">
                            {done.applied
                                ? `The renewal applied for on ${fullDate(done.applied)}`
                                : 'The renewal'}
                            {done.reference ? ' and its OREG number come' : ' comes'} off when you save.
                            The change log keeps the old ones.
                        </p>
                        <button type="button" onClick={onKeepRenewal} className={secondaryButton}>
                            Not yet
                        </button>
                    </div>
                )}

            {/* Food safety.

                The expiry is the part that matters. A certificate nobody is
                watching is one that has quietly run out, and finding that out
                during an inspection is the expensive way round.

                Two years is offered when a date is sat, and it can be changed,
                because a certificate that says something different should be
                able to say something different here. */}
            </ModalSection>

            <ModalSection
                title="Food safety"
            >

                <div className="mb-3">
                    <label className={labelClass}>Training held</label>
                    <LockedField label="Training held" value={formData.foodSafetyLevel}
                        display={FOOD_SAFETY_LEVELS.find(l => l.value === formData.foodSafetyLevel)?.label}>
                        <select
                            value={formData.foodSafetyLevel}
                            onChange={e => onChange('foodSafetyLevel', e.target.value)}
                            className={fieldClass}
                        >
                            {FOOD_SAFETY_LEVELS.map(l => (
                                <option key={l.value} value={l.value}>{l.label}</option>
                            ))}
                        </select>
                    </LockedField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label className={labelClass}>Training date</label>
                        <LockedField label="Training date" value={formData.foodSafetyIssued}
                            display={fullDate(formData.foodSafetyIssued)}>
                            <input
                                type="date"
                                value={formData.foodSafetyIssued}
                                onChange={e => {
                                    onChange('foodSafetyIssued', e.target.value)
                                    // The expiry follows the date it was sat, every
                                    // time that date changes. Two years is the term,
                                    // and the box underneath is still free, so a
                                    // certificate saying eighteen months can say so.
                                    // Filling only an empty box was too timid: it
                                    // meant correcting a wrong sat date left the old
                                    // expiry sitting there being wrong.
                                    onChange('foodSafetyExpires',
                                        e.target.value ? expiryFrom(e.target.value) : '')
                                }}
                                className={fieldClass}
                            />
                        </LockedField>
                    </div>
                    <div>
                        <label className={labelClass}>Expires</label>
                        <LockedField label="Training expiry" value={formData.foodSafetyExpires}
                            display={fullDate(formData.foodSafetyExpires)}>
                            <input
                                type="date"
                                value={formData.foodSafetyExpires}
                                onChange={e => onChange('foodSafetyExpires', e.target.value)}
                                className={fieldClass}
                            />
                        </LockedField>
                    </div>
                </div>
                <p className={hintClass}>
                    Set to two years after the training date whenever that date changes. You can
                    change it. The roster warns before it expires.
                </p>

            </ModalSection>

            <ModalSection title="Notes">
                <input
                    type="text"
                    value={formData.notes}
                    onChange={e => onChange('notes', e.target.value)}
                    className={fieldClass}
                    placeholder="Optional note"
                />
            </ModalSection>

            {problem && (
                <ErrorBanner className="mx-6 mb-4">{problem}</ErrorBanner>
            )}

            <div className={modalFooter}>
                <button
                    type="button"
                    onClick={onCancel}
                    className={secondaryButton}
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    disabled={saving || !!problem}
                    className={primaryButton('lg')}
                >
                    {saving ? 'Saving...' : submitLabel}
                </button>
            </div>
        </form>
    )
}
