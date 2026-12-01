// Imported into the generated service worker: tapping an appointment notification opens/focuses the app.
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url = new URL(e.notification.data?.url ?? '', self.registration.scope).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const win = list[0]
    return win ? win.focus().then(() => win.navigate(url)).catch(() => {}) : self.clients.openWindow(url)
  }))
})
