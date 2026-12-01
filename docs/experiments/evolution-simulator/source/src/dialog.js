export function closeOnDialogBackdrop(event, close) {
  const dialog = event.currentTarget
  if (!(dialog instanceof HTMLDialogElement) || event.target !== dialog) return

  const bounds = dialog.getBoundingClientRect()
  const outside = event.clientX < bounds.left || event.clientX > bounds.right ||
    event.clientY < bounds.top || event.clientY > bounds.bottom
  if (outside) close()
}
