<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- com.looping.{{id}} — launchd trigger for worker {{id}} (SPEC §2.1, §2.3).
     Rendered by the looping scaffold from trigger.spec "HH:MM" (daily).
     StartCalendarInterval catches up: unlike cron, a job missed while the
     machine was asleep or off fires once on the next wake (man launchd.plist).
     The rendered copy lives in the home as a reference — installing it is
     human hands: cp to ~/Library/LaunchAgents/ + launchctl load. -->
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.looping.{{id}}</string>
    <key>ProgramArguments</key>
    <array>
        <string>bash</string>
        <string>{{home_abs}}/run.sh</string>
    </array>
    <key>StartCalendarInterval</key>
    <dict>
        <key>Hour</key>
        <integer>{{trigger_hour}}</integer>
        <key>Minute</key>
        <integer>{{trigger_minute}}</integer>
    </dict>
    <key>StandardOutPath</key>
    <string>{{home_abs}}/run.log</string>
    <key>StandardErrorPath</key>
    <string>{{home_abs}}/run.log</string>
</dict>
</plist>
