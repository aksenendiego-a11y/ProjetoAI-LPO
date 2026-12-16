"""Gera o ícone do ProjetoAI LPO por código: barra com anilhas coloridas
sobre azul-marinho, na identidade do preview. Sem copiar o ícone do
ProjetoAI principal."""
from PIL import Image, ImageDraw

NAVY = (18, 38, 58, 255)
TEAL = (14, 159, 138, 255)
ORANGE = (232, 106, 44, 255)
RED = (201, 59, 50, 255)
BAR = (217, 229, 238, 255)


def desenhar(tamanho, fundo):
    img = Image.new("RGBA", (tamanho, tamanho), fundo)
    d = ImageDraw.Draw(img)
    s = tamanho / 1024
    cy = 512 * s
    # Barra horizontal
    d.rounded_rectangle([110 * s, cy - 26 * s, 914 * s, cy + 26 * s], radius=26 * s, fill=BAR)
    # Anilhas: vermelha grande, laranja média, teal pequena, dos dois lados
    for cx, raio, cor in [
        (250, 300, RED), (774, 300, RED),
        (372, 218, ORANGE), (652, 218, ORANGE),
        (452, 140, TEAL), (572, 140, TEAL),
    ]:
        d.ellipse([(cx - raio) * s, cy - raio * s, (cx + raio) * s, cy + raio * s], fill=cor)
        furo = raio * 0.34
        d.ellipse([(cx - furo) * s, cy - furo * s, (cx + furo) * s, cy + furo * s], fill=NAVY)
    # Trecho central da barra por cima dos furos
    d.rounded_rectangle([430 * s, cy - 26 * s, 594 * s, cy + 26 * s], radius=26 * s, fill=BAR)
    return img


desenhar(1024, NAVY).save("assets/icon.png")
# Foreground do ícone adaptativo: transparente, desenho menor (zona segura)
fg = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
arte = desenhar(760, (0, 0, 0, 0))
fg.alpha_composite(arte, (132, 132))
fg.save("assets/android-icon-foreground.png")
print("assets/icon.png e assets/android-icon-foreground.png gerados")
