import { v7 } from 'uuid'

// Identity only. Use explicit dates and business numbers for ordering and display.
export function newId(): string {
  return v7()
}
