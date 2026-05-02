export default function BackgroundAttribution({ background, className = '', isVisible }) {
  if (!isVisible || background?.provider !== 'pexels') {
    return null
  }

  const photographer = background.photographer
  const photographerUrl = background.photographerUrl || background.photoUrl
  const pexelsUrl = background.photoUrl || 'https://www.pexels.com'

  return (
    <p className={`mx-auto max-w-full truncate text-center text-[10px] leading-4 text-[color:var(--text-soft)] [text-shadow:0_1px_10px_rgba(0,0,0,0.42)] ${className}`}>
      {photographer ? (
        <>
          Photo by{' '}
          {photographerUrl ? (
            <a
              className="text-[color:var(--text-muted)] underline-offset-2 transition duration-200 hover:text-[color:var(--text-primary)] hover:underline"
              href={photographerUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {photographer}
            </a>
          ) : (
            <span>{photographer}</span>
          )}{' '}
          on{' '}
        </>
      ) : (
        'Photo on '
      )}
      <a
        className="text-[color:var(--text-muted)] underline-offset-2 transition duration-200 hover:text-[color:var(--text-primary)] hover:underline"
        href={pexelsUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        Pexels
      </a>
    </p>
  )
}
