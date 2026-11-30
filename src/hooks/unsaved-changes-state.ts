const dirtyForms = new Set<symbol>()
const listeners = new Set<() => void>()

export function isAnyUnsavedFormDirty() {
  return dirtyForms.size > 0
}

function notify() {
  listeners.forEach((listener) => listener())
}

export function registerUnsavedForm(id: symbol) {
  if (dirtyForms.has(id)) {
    return () => undefined
  }
  dirtyForms.add(id)
  notify()
  return () => {
    if (dirtyForms.delete(id)) {
      notify()
    }
  }
}

export function subscribeUnsavedFormChanges(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
