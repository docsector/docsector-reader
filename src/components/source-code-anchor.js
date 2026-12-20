export function buildSourceCodeLineAnchorId(anchorPrefix, line) {
  return `${anchorPrefix}${line}`
}

export function normalizeSourceCodeRoutePath(routePath) {
  const value = String(routePath || '').trim()
  if (value === '' || value === '/') {
    return '/'
  }

  return value.endsWith('/') ? value : `${value}/`
}

export function resolveSourceCodeLineHref(router, routePath, routeQuery, anchorId) {
  return router.resolve({
    path: normalizeSourceCodeRoutePath(routePath),
    query: routeQuery,
    hash: `#${anchorId}`
  }).href
}

export function shouldHandleSourceCodeLineActivation(event) {
  return !(event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
}
