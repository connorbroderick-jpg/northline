export default function GlassCard({ as: Component = 'section', children, className = '' }) {
  return (
    <Component
      className={`glass-panel rounded-[30px] border border-[color:var(--panel-border)] bg-[color:var(--panel-bg)] p-5 shadow-[var(--panel-shadow)] backdrop-blur-[22px] sm:p-6 ${className}`}
    >
      {children}
    </Component>
  )
}
