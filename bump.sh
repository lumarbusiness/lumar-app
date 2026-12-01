#!/bin/sh
# Verhoogt de versie van de app: CACHE in sw.js en APP_VERSION/APP_BUILD in app.js
v=$(grep -o "lumar-v[0-9]*" sw.js | head -1 | tr -dc 0-9); n=$((v+1))
sed -i "s/lumar-v$v/lumar-v$n/" sw.js
sed -i "s/^const APP_VERSION = [0-9]*;/const APP_VERSION = $n;/; s/^const APP_BUILD = '[0-9-]*';/const APP_BUILD = '$(date +%F)';/" app.js
echo "versie v$n"
