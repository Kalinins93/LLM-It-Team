param()
$uri = "http://localhost:3000/v1/workflows/run"
$headers = @{ Authorization = "Bearer app-HX4ePwKx0UB108STYD1xrCiA"; "Content-Type" = "application/json" }
$tasks = @(
  "Improve Interview Prep UI: buttons, layout, mobile, accessibility. Then deploy prod.",
  "Add more interview questions and better answer checking. Then deploy prod.",
  "Run regression: check backend API and frontend buttons on prod http://localhost:3001. Fix bugs if found.",
  "Polish service: status, progress, filters, clearer UX. Then deploy prod."
)
$i = 0
while ($true) {
  $hour = (Get-Date).Hour
  if ($hour -ge 8 -and $hour -lt 22) { break }
  $task = $tasks[$i % $tasks.Count] + " Time: $(Get-Date -Format s)"
  $body = @{ inputs = @{ task = $task }; response_mode = "streaming"; user = "night-loop" } | ConvertTo-Json -Depth 5
  try {
    Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -Body $body -TimeoutSec 30 | Out-Null
    Add-Content -Path "C:\Users\ilkalinin\LLM-It-Team\scripts\night-loop.log" -Value "$(Get-Date -Format s) STARTED: $task"
  } catch {
    Add-Content -Path "C:\Users\ilkalinin\LLM-It-Team\scripts\night-loop.log" -Value "$(Get-Date -Format s) ERROR: $($_.Exception.Message)"
  }
  $i++
  Start-Sleep -Seconds 1800
}
