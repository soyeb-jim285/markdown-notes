export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').slice(0, 120) })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
