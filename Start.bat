@echo off
setlocal
title download. - Web
cd /d "%~dp0"

set "PYTHON_EXE="
for %%P in ("%USERPROFILE%\AppData\Local\Python\bin\python.exe" "%LOCALAPPDATA%\Python\bin\python.exe" "%ProgramFiles%\PyManager\python.exe") do (
    if not defined PYTHON_EXE if exist "%%~fP" (
        "%%~fP" -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
        if not errorlevel 1 set "PYTHON_EXE=%%~fP"
    )
)

if not defined PYTHON_EXE (
    for /f "delims=" %%P in ('where.exe python 2^>nul') do (
        if not defined PYTHON_EXE if /i not "%%~dpP"=="%LOCALAPPDATA%\Microsoft\WindowsApps\" (
            "%%~fP" -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>nul
            if not errorlevel 1 set "PYTHON_EXE=%%~fP"
        )
    )
)

if not defined PYTHON_EXE (
    echo [ERRO] Python 3.11 ou superior nao foi encontrado.
    echo Instale o Python e volte a executar este ficheiro.
    pause
    exit /b 1
)

"%PYTHON_EXE%" -c "import fastapi, mutagen, uvicorn, yt_dlp, yt_dlp_ejs, sys; sys.exit(0 if tuple(map(int, yt_dlp.version.__version__.split('.'))) >= (2026, 11, 23) else 1)" >nul 2>nul
if errorlevel 1 (
    echo A instalar os componentes necessarios. Aguarde...
    "%PYTHON_EXE%" -m pip install -r requirements.txt
    if errorlevel 1 (
        echo.
        echo [ERRO] Nao foi possivel instalar os componentes.
        echo Verifique a ligacao a Internet e tente novamente.
        pause
        exit /b 1
    )
)

if not exist "%~dp0frontend\dist\index.html" (
    where.exe npm >nul 2>nul
    if errorlevel 1 (
        echo [ERRO] Node.js e npm sao necessarios para preparar a interface.
        echo Instala Node.js ou restaura a pasta frontend\dist.
        pause
        exit /b 1
    )
    echo A preparar a nova interface web...
    call npm --prefix "%~dp0frontend" ci
    if errorlevel 1 (
        echo [ERRO] Nao foi possivel instalar as dependencias da interface.
        pause
        exit /b 1
    )
    call npm --prefix "%~dp0frontend" run build
    if errorlevel 1 (
        echo [ERRO] Nao foi possivel compilar a interface.
        pause
        exit /b 1
    )
)

echo.
echo A iniciar o servidor web do download...
echo A interface sera aberta no navegador quando o servidor estiver pronto.
echo Mantenha esta janela aberta enquanto utiliza a aplicacao.
echo.
"%PYTHON_EXE%" -u "%~dp0app.py"
if errorlevel 1 (
    echo.
    echo [ERRO] O servidor terminou com erro. Consulte app.log para mais detalhes.
    pause
    exit /b 1
)
echo.
echo O servidor foi encerrado.
pause
exit /b 0
