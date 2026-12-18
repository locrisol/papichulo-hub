// The small diamond that goes with the violet on a day with different hours.
//
// A drawn shape and not a glyph: a font may not have one, and the PDF's fonts
// certainly do not, so the picture and the PDF draw the same shape by hand.
// It takes its colour from the text around it (currentColor), so it is violet
// wherever the words beside it are and white on a dark heading.
//
// Announced as "Different hours" by default. Where the words are already
// beside it, pass decorative so a screen reader does not say it twice.
export default function ChangedHoursMark({ decorative = false, className = '' }) {
    return (
        <svg
            viewBox="0 0 10 10"
            className={`inline-block w-2 h-2 flex-shrink-0 align-baseline ${className}`}
            role={decorative ? undefined : 'img'}
            aria-label={decorative ? undefined : 'Different hours'}
            aria-hidden={decorative ? 'true' : undefined}
            data-changed-hours-mark=""
        >
            <path d="M5 0 L10 5 L5 10 L0 5 Z" fill="currentColor" />
        </svg>
    )
}
