export const LIVE_REFRESH_EVENT = 'hris:live-refresh'
export const RECONNECTED_EVENT = 'hris:reconnected'
let connected = false

export function isLiveRefreshConnected() {
  return connected
}

export function setLiveRefreshConnected(value) {
  connected = value
}

export function publishLiveRefresh(topic) {
  window.dispatchEvent(new CustomEvent(LIVE_REFRESH_EVENT, { detail: topic }))
}

export function publishReconnected() {
  window.dispatchEvent(new Event(RECONNECTED_EVENT))
}
