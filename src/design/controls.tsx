import { forwardRef, useRef, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes,
  type ReactNode, type TextareaHTMLAttributes } from 'react'
import { ArrowLeft, ChevronLeft, Search, X, type LucideIcon } from 'lucide-react'

const classes = (base: string, extra?: string) => extra ? base + ' ' + extra : base

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive'
  scale?: 'small' | 'regular' | 'large'
  pill?: boolean
  busy?: boolean
}

// Preserve explicit submit semantics. Icon-only actions require a spoken label.
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({
  type = 'button', variant = 'outline', scale = 'regular', pill, busy, disabled, className, ...props
}, ref) {
  return <button ref={ref} type={type} className={classes('ui-button', className)}
    data-variant={variant} data-size={scale} data-pill={pill || undefined} disabled={disabled || busy} aria-busy={busy} {...props}/>
})

type IconProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> & {
  label: string
  icon: LucideIcon
}
export const IconButton = forwardRef<HTMLButtonElement, IconProps>(function IconButton({
  type = 'button', label, icon: Icon, className, ...props
}, ref) {
  return <button ref={ref} type={type} className={classes('icon-button', className)} aria-label={label} {...props}>
    <Icon aria-hidden="true"/>
  </button>
})

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({className, ...props}, ref) {
  return <input ref={ref} className={classes('ui-field', className)} {...props}/>
})
export const TextArea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea({className, ...props}, ref) {
  return <textarea ref={ref} className={classes('ui-field', className)} {...props}/>
})

type SearchProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  'aria-label': string
  value: string
  onValueChange: (next: string) => void
  clearLabel?: string
  type?: 'search' | 'text'
}

// Keep the whole field tappable and the clear action outside the input's label.
// A named reset replaces the browser's search decoration and returns focus.
export function SearchField({value, onValueChange, clearLabel, className, type = 'search', ...props}: SearchProps) {
  const field = useRef<HTMLInputElement>(null)
  return <div className={classes('ui-search', className)}>
    <Search aria-hidden="true"/>
    <Input {...props} ref={field} type={clearLabel ? 'text' : type} value={value}
      onChange={event => onValueChange(event.target.value)}/>
    {clearLabel && value && <IconButton icon={X} label={clearLabel} disabled={props.disabled || props.readOnly}
      onClick={() => { onValueChange(''); field.current?.focus({preventScroll:true}) }}/>}
  </div>
}

type BackProps = ButtonHTMLAttributes<HTMLButtonElement> & {variant?: 'page' | 'toolbar'}
export function BackButton({variant = 'page', className, children, ...props}: BackProps) {
  const Icon = variant === 'toolbar' ? ArrowLeft : ChevronLeft
  return <button type="button" {...props} className={classes('ui-back', className)} data-variant={variant}>
    <Icon size={16} aria-hidden="true"/><span className="icon-label">{children}</span>
  </button>
}

type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'
export function StatusBadge({tone, children}: {tone: Tone, children: ReactNode}) {
  return <span className="ui-status" data-tone={tone}>{children}</span>
}

export function CountBadge({value, className, ...props}: HTMLAttributes<HTMLElement> & {value: number}) {
  return <b className={classes('ui-count', className)} {...props}><span>{value}</span></b>
}

export function Tag({children, className}: {children: ReactNode, className?: string}) {
  return <span className={classes('ui-tag', className)}>{children}</span>
}
