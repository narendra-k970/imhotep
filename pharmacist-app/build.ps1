$ErrorActionPreference = "Stop"

$Sdk = "$env:LOCALAPPDATA\Android\Sdk"
$PlatformJar = "$Sdk\platforms\android-33\android.jar"
$BuildTools = "$Sdk\build-tools\34.0.0"

$Root = $PSScriptRoot
$Build = "$Root\build"
$OutApk = (Resolve-Path "$Root\..").Path + "\Imhotep_Pharmacist_App.apk"

if (Test-Path $Build) { Remove-Item -Recurse -Force $Build }
New-Item -ItemType Directory -Force -Path "$Build\res_compiled", "$Build\gen", "$Build\classes", "$Build\dex" | Out-Null

Write-Host "1. Compiling resources with aapt2..."
& "$BuildTools\aapt2.exe" compile --dir "$Root\src\main\res" -o "$Build\res_compiled\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "2. Linking resources..."
& "$BuildTools\aapt2.exe" link `
  -I $PlatformJar `
  --manifest "$Root\src\main\AndroidManifest.xml" `
  --java "$Build\gen" `
  -A "$Root\src\main\assets" `
  -o "$Build\unaligned.apk" `
  "$Build\res_compiled\res.zip"
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "3. Compiling Java sources..."
$JavaFiles = Get-ChildItem -Path "$Root\src\main\java", "$Build\gen" -Recurse -Filter "*.java" | ForEach-Object { $_.FullName }
& javac -encoding UTF-8 -source 11 -target 11 -cp $PlatformJar -d "$Build\classes" $JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "4. Converting bytecode to DEX with d8..."
$ClassFiles = Get-ChildItem -Path "$Build\classes" -Recurse -Filter "*.class" | ForEach-Object { $_.FullName }
& "$BuildTools\d8.bat" --lib $PlatformJar --min-api 26 --output "$Build\dex" $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "5. Adding classes.dex to APK..."
Copy-Item "$Build\unaligned.apk" "$Build\with_dex.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open("$Build\with_dex.zip", "Update")
[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$Build\dex\classes.dex", "classes.dex") | Out-Null
$zip.Dispose()

Write-Host "6. Aligning APK with zipalign..."
& "$BuildTools\zipalign.exe" -f -p 4 "$Build\with_dex.zip" "$Build\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

Write-Host "7. Signing APK with apksigner..."
$Keystore = "$Build\dev-release.keystore"
$ErrorActionPreference = "Continue"
& keytool -genkeypair -keystore $Keystore -storepass imhotep123 -keypass imhotep123 -alias imhotep -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Imhotep Pharmacist, O=Imhotep, C=IN" 2>&1 | Out-Null
$ErrorActionPreference = "Stop"
if ($LASTEXITCODE -ne 0) { throw "keytool failed" }

& "$BuildTools\apksigner.bat" sign --ks $Keystore --ks-pass pass:imhotep123 --key-pass pass:imhotep123 --out $OutApk "$Build\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

Write-Host "8. Verifying APK signature..."
& "$BuildTools\apksigner.bat" verify $OutApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

Write-Host "SUCCESS: Install-ready APK created at $OutApk"
