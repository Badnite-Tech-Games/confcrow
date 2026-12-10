# Signs release installers for the in-app updater. The private key stays on the maker's computer, never in the repository.
param([Parameter(Mandatory)][string[]]$File, [string]$Key = "$HOME\.badnite\update-key.pem")
$ErrorActionPreference = 'Stop'
$ecdsa = [System.Security.Cryptography.ECDsa]::Create()
$ecdsa.ImportFromPem((Get-Content $Key -Raw))
foreach ($path in $File) {
    $full = (Resolve-Path $path).Path
    $data = [System.Text.Encoding]::UTF8.GetBytes((Split-Path $full -Leaf) + "`n") + [System.IO.File]::ReadAllBytes($full)
    [System.IO.File]::WriteAllBytes("$full.sig", $ecdsa.SignData([byte[]]$data, [System.Security.Cryptography.HashAlgorithmName]::SHA256))
    "signed $full"
}
