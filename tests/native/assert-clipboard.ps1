param([Parameter(Mandatory = $true)][string]$ExpectedBase64)
$ErrorActionPreference = 'Stop'
$expectedText = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($ExpectedBase64))
$actualText = Get-Clipboard -Raw
if ($actualText -ceq $expectedText) {
    [Console]::Write('MATCH')
} else {
    # Never print clipboard contents: only the synthetic fixture is in scope.
    throw 'OS clipboard does not match the copy test fixture.'
}
