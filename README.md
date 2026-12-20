# download.

Uma aplicação web local para guardar vídeos e áudio de sites compatíveis, como YouTube, SoundCloud, Vimeo e outros. A disponibilidade depende do site, da ligação e dos direitos de acesso ao conteúdo.

---

## ✨ Funcionalidades Principais

- **Qualidades Sem Limite**:
  - **Vídeo**: 8K Ultra HD (4320p), 4K (2160p), 2K Quad HD (1440p), 1080p 60fps, 720p, 480p nos formatos **MP4** e **MKV**.
  - **Música e Áudio**: Conversão profissional em **MP3 (320 kbps Master)**, **FLAC (Lossless sem perdas)**, **WAV (Qualidade de Estúdio)**, **M4A/AAC** e **OPUS**.
- **Metadados e Capas Embutidas**:
  - Embutimento automático de capa (ID3 artwork) e tags de autor, álbum e faixa.
- **Detecção Inteligente**:
  - Cole qualquer link para inspecionar instantaneamente a miniatura, duração, canal e resoluções disponíveis.
- **Conteúdo com sessão iniciada**:
  - Opção desligada por defeito para usar cookies aplicáveis do Edge, Chrome ou Firefox. A aplicação pede confirmação para cada site e nunca solicita a palavra-passe. A sessão só dá acesso ao conteúdo permitido pela conta; não remove proteções ou bloqueios do site.
- **Suporte a Playlists e Álbuns**:
  - Transfere listas de reprodução quando o site as disponibiliza ao extrator.
- **Fila em Tempo Real**:
  - Acompanhe progresso, velocidade, tamanho, tempo estimado e estado do processamento.
  - Podes adicionar qualquer número de transferências à fila. A aplicação processa uma de cada vez e guarda o histórico completo.
  - Podes cancelar durante o download ou a conversão. Se uma tarefa ficar três minutos sem progresso, termina com erro e a fila avança.
- **Gestão de Arquivos**:
  - Botões diretos para **Reproduzir** no seu player padrão e **Abrir Pasta** no Explorador do Windows.
  - Seletor nativo para definir o destino antes de cada transferência. Cada tarefa mantém a sua pasta.
- **Interface adaptável**: Modo claro e escuro, com disposição ajustada a diferentes tamanhos de janela.

---

## 🌐 Como Iniciar a Aplicação

Basta clicar duas vezes em `Start.bat`. A aplicação inicia o servidor e abre a interface no navegador padrão. Os dois atalhos `Iniciar_App.bat` e `Iniciar_Navegador.bat` chamam o mesmo arranque web.

O servidor fica disponível apenas neste computador (`127.0.0.1`) e escolhe automaticamente uma porta livre a partir de `8877`.

---

## 🛠️ Requisitos e Tecnologias

- **Python 3.11+** para o servidor e motor de transferências.
- **React + TypeScript + Vite** para a interface web. A versão compilada é incluída.
- **Node.js 22+** ou **Deno 2.3+** para o suporte ao YouTube. Para voltar a compilar a interface, usa Node.js.
- **FFmpeg 9.0+** (já integrado no sistema para união de fluxos de vídeo e áudio).
- **yt-dlp**: Motor de extração mais potente e atualizado da atualidade.
- **FastAPI + Uvicorn**: API local e servidor web.

### Limites dos sites

Nem todos os links são transferíveis. O Spotify, por exemplo, protege as faixas e não permite exportá-las como ficheiros nesta aplicação; para ouvir sem Internet, usa a funcionalidade offline da aplicação oficial. Conteúdo privado ou restrito também pode exigir uma sessão legítima e continuar indisponível para transferência.
