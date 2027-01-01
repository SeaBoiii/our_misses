import { useEffect, useState, type ReactNode } from 'react'

/** A button that ignores its first second: for results that land right where you were just mashing. */
export function SleepyButton({ onClick, children }: { onClick(): void; children: ReactNode }) {
  const [awake, setAwake] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setAwake(true), 1_000)
    return () => clearTimeout(id)
  }, [])
  return <button className="pill" onClick={onClick} disabled={!awake}>{children}</button>
}
