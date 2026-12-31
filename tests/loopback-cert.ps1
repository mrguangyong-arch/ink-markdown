# Test-process-only HTTPS certificate. Nothing is installed into the Windows trust store.
using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates
$ErrorActionPreference='Stop'
$rsa=[RSA]::Create(2048)
try {
  $request=[CertificateRequest]::new('CN=127.0.0.1',$rsa,[HashAlgorithmName]::SHA256,[RSASignaturePadding]::Pkcs1)
  $names=[SubjectAlternativeNameBuilder]::new()
  $names.AddIpAddress([Net.IPAddress]::Loopback)
  $request.CertificateExtensions.Add($names.Build())
  $cert=$request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5),[DateTimeOffset]::UtcNow.AddHours(1))
  try { @{cert=$cert.ExportCertificatePem();key=$rsa.ExportPkcs8PrivateKeyPem()} | ConvertTo-Json -Compress }
  finally {$cert.Dispose()}
} finally {$rsa.Dispose()}
