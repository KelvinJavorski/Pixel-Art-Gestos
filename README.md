# Pixel de Ar

Pixel art no navegador, desenhada com gestos das mãos pela câmera. Toque e mouse também funcionam. Protótipo v1.

## Clonar e rodar em outro PC

Precisa de git, Python 3 (só para servir os arquivos) e internet (o MediaPipe vem de CDN). Não há nada para instalar.

```bash
git clone https://github.com/KelvinJavorski/Pixel-Art-Gestos.git
cd Pixel-Art-Gestos
python3 -m http.server 8000     # no Windows: python -m http.server 8000
```

Abra `http://localhost:8000`. No iPhone/iPad a câmera exige `https://`.

Testes (opcional, Node 22 ou mais novo): `node --test tests/*.test.mjs`

O desenho fica salvo no navegador de cada aparelho; para levá-lo a outro, exporte o PNG.

Arquitetura, gestos e calibração: [CLAUDE.md](CLAUDE.md).
