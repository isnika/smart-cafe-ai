[CmdletBinding()]
param(
    [switch]$SkipMaven,
    [string[]]$Service
)

$ErrorActionPreference = 'Stop'
$backendPath = $PSScriptRoot

Push-Location -LiteralPath $backendPath
try {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw 'Không tìm thấy lệnh docker. Hãy kiểm tra cài đặt Docker Desktop.'
    }

    Write-Host '[1/3] Kiểm tra Docker Engine...' -ForegroundColor Cyan
    docker info --format '{{.ServerVersion}}'
    if ($LASTEXITCODE -ne 0) {
        throw 'Không kết nối được Docker Engine. Hãy mở Docker Desktop rồi chạy lại.'
    }

    if ($SkipMaven) {
        Write-Host '[2/3] Sử dụng các file JAR hiện có trong target.' -ForegroundColor Cyan
    } else {
        Write-Host '[2/3] Đóng gói JAR bằng Maven trong Docker...' -ForegroundColor Cyan
        $startTime = Get-Date
        $mavenArgs = @(
            'run', '--rm'
            '--mount', "type=bind,source=$backendPath,target=/workspace"
            '--mount', 'type=volume,source=smartcafe-maven-cache,target=/root/.m2'
            '-w', '/workspace'
            'maven:3.10.2-eclipse-temurin-17'
            'mvn', '-B', 'clean', 'package', '-DskipTests'
        )
        docker @mavenArgs
        if ($LASTEXITCODE -ne 0) {
            throw 'Maven đóng gói thất bại. Xem lỗi Maven phía trên.'
        }
        $elapsed = (Get-Date) - $startTime
        Write-Host ('Đóng gói thành công sau {0:mm\:ss}.' -f $elapsed)
    }

    Write-Host '[3/3] Build Docker images...' -ForegroundColor Cyan
    docker compose build @Service
    if ($LASTEXITCODE -ne 0) {
        throw 'Docker Compose build thất bại. Xem tên service và file gây lỗi phía trên.'
    }

    Write-Host 'Build Docker thành công.' -ForegroundColor Green
    Write-Host 'Khởi chạy hệ thống bằng docker compose up -d từ thư mục backend.'
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    Pop-Location
}


Lệnh build/recreate: 
 
  cd backend 
 
  docker run --rm -v "${PWD}:/workspace" -w /workspace ` 
    maven:3.9.9-eclipse-temurin-17 ` 
    mvn -q -f intelligence-service/pom.xml -DskipTests package 
 
  docker run --rm -v "${PWD}:/workspace" -w /workspace ` 
    maven:3.9.9-eclipse-temurin-17 ` 
    mvn -q -f order-service/pom.xml -DskipTests package 
 
  docker compose -f docker-compose.yml -f docker-compose.local.yml ` 
    build intelligence-service order-service 
 
  docker compose -f docker-compose.yml -f docker-compose.local.yml ` 
    up -d --no-deps intelligence-service order-service 
 
  cd ai-service 
 
  docker compose build ai-service 
  docker compose up -d --no-deps ai-service 


PS C:\Users\pc\OneDrive\Máy tính\srcNK\smart-cafe-ai> cd C:\cloudflared                                   
PS C:\cloudflared>  .\cloudflared.exe tunnel --url http://localhost:5173


 