# Measures, with Microsoft Word's own layout engine, the displayed page number
# of every body heading that the proposal's Table of Contents lists, plus the
# total page count. Output: JSON { headings: { "<text>": page }, totalPages }.
# Usage: pwsh measure-pages.ps1 -Path <docx> [-Pdf <out.pdf>]
param(
  [Parameter(Mandatory = $true)][string]$Path,
  [string]$Pdf = ''
)
$ErrorActionPreference = 'Stop'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open((Resolve-Path $Path).Path, $false, $true)
  $doc.Repaginate()
  $pattern = '^(CHAPTER [A-Z]+|\d+\.\d+ .+|REFERENCES)$'
  $prelims = @('APPROVAL PAGE', 'DEDICATION', 'ACKNOWLEDGEMENT', 'ABSTRACT', 'TABLE OF CONTENTS')
  $result = [ordered]@{}
  $inToc = $false
  $tocDone = $false
  foreach ($p in $doc.Paragraphs) {
    $t = $p.Range.Text.Trim()
    if (-not $tocDone -and $prelims -contains $t -and -not $result.Contains($t)) {
      $result[$t] = $p.Range.Information(1)
    }
    if ($t -eq 'TABLE OF CONTENTS') { $inToc = $true; continue }
    if ($inToc -and $t -eq 'CHAPTER ONE') { $inToc = $false; $tocDone = $true }
    if (-not $tocDone -or $t.Length -gt 120) { continue }
    if ($t -match $pattern -and -not $result.Contains($t)) {
      $result[$t] = $p.Range.Information(1)   # wdActiveEndAdjustedPageNumber
    }
  }
  $total = $doc.ComputeStatistics(2)          # wdStatisticPages
  if ($Pdf) { $doc.ExportAsFixedFormat($Pdf, 17) }   # wdExportFormatPDF
  $doc.Close($false)
  [ordered]@{ headings = $result; totalPages = $total } | ConvertTo-Json -Compress
}
finally {
  $word.Quit()
  [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
}
