#!/bin/zsh
set -eu
cd "${0:A:h}"
url=http://127.0.0.1:4205/series
ready() {
  /usr/bin/curl --noproxy '*' -fsS --max-time 2 "$url" 2>/dev/null | /usr/bin/grep -q '<title>Серии миров · Букашки</title>'
}
if ready; then
  exec /usr/bin/open "$url"
fi
export PATH="/Applications/ChatGPT.app/Contents/Resources:/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "Букашки · Оставьте это окно открытым, пока работает панель."
exec node serve.cjs 4205 --open-series
