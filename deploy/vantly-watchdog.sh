#!/bin/sh
# Vantly watchdog - keeps vantly.social running.
# Run from root's cron every 5 minutes:
#   */5 * * * * /home/vantly/vantly/deploy/vantly-watchdog.sh
#
# Each run checks every part of the app and restarts ONLY the part that is
# down. A part must fail 2 runs in a row (about 10 minutes) before anything
# is restarted, so a normal startup or deploy is never interrupted.
# Replaces orchestrator-watchdog.sh (the orchestrator check is included here).
#
# Pause during maintenance:  touch /home/vantly/vantly/watchdog.pause
# Resume:                    rm /home/vantly/vantly/watchdog.pause
# Log:                       /home/vantly/vantly/watchdog.log

APP_DIR=/home/vantly/vantly
LOG=$APP_DIR/watchdog.log
STATE=$APP_DIR/.watchdog
FAILS_BEFORE_ACTION=2
PUBLIC_URL=http://127.0.0.1:4007/api/   # host port -> nginx in the postiz container
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

mkdir -p "$STATE"
log() { echo "$(date '+%F %T') $*" >> "$LOG"; }

# Only one run at a time
exec 9>"$STATE/lock"
flock -n 9 || exit 0

[ -f "$APP_DIR/watchdog.pause" ] && exit 0

# Keep the log to the last 2000 lines
if [ -f "$LOG" ] && [ "$(wc -l < "$LOG")" -gt 3000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi

# failed NAME  -> counts a failure; returns 0 when it is time to act
failed() {
  n=$(cat "$STATE/$1" 2>/dev/null || echo 0)
  n=$((n + 1))
  echo "$n" > "$STATE/$1"
  log "$1: check failed ($n/$FAILS_BEFORE_ACTION)"
  if [ "$n" -ge "$FAILS_BEFORE_ACTION" ]; then
    echo 0 > "$STATE/$1"        # next action only after another 2 failures
    touch "$STATE/$1.acted"
    return 0
  fi
  return 1
}

# passed NAME  -> clears the failure count; logs recovery after an action
passed() {
  rm -f "$STATE/$1"
  if [ -f "$STATE/$1.acted" ]; then
    rm -f "$STATE/$1.acted"
    log "$1: back up"
  fi
}

running() { [ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null)" = "true" ]; }
health()  { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$1" 2>/dev/null; }

# probe PORT PATH -> 0 if the service inside the postiz container answers
probe() {
  timeout 40 docker exec postiz node -e \
    "fetch('http://localhost:$1$2',{signal:AbortSignal.timeout(20000)}).then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))" \
    >/dev/null 2>&1
}

# 1. Containers: start any that are stopped (no rebuild, no recreate).
#    temporal-elasticsearch is left out: docker-compose.override.yml on the
#    server disables it (ENABLE_ES=false).
started=0
for c in postiz-postgres postiz-redis temporal-postgresql temporal postiz; do
  if running "$c"; then
    passed "container-$c"
  elif failed "container-$c"; then
    log "container-$c: starting"
    docker start "$c" >> "$LOG" 2>&1
    started=1
  fi
done
# Give freshly started containers time; check the app on the next run
[ "$started" = 1 ] && exit 0
running postiz || exit 0

# 2. Database and Redis: restart if Docker reports them unhealthy
for c in postiz-postgres postiz-redis; do
  if [ "$(health "$c")" = "unhealthy" ]; then
    if failed "health-$c"; then
      log "health-$c: restarting container"
      docker restart "$c" >> "$LOG" 2>&1
      exit 0
    fi
  else
    passed "health-$c"
  fi
done

# 3. Processes inside the app container: restart only the one that is down
restarted=0
check_process() {   # NAME PORT PATH
  if probe "$2" "$3"; then
    passed "$1"
  elif failed "$1"; then
    log "$1: restarting"
    docker exec postiz pm2 restart "$1" >> "$LOG" 2>&1
    restarted=1
  fi
}
check_process backend      3000 /
check_process frontend     4200 /
check_process orchestrator 3002 /health/status
[ "$restarted" = 1 ] && exit 0

# 4. Public path (nginx inside the container, via the host port)
code=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$PUBLIC_URL")
if [ "$code" = "200" ]; then
  passed public
elif failed public; then
  log "public: $PUBLIC_URL returned $code although the processes answer - restarting the postiz container"
  docker restart postiz >> "$LOG" 2>&1
fi
