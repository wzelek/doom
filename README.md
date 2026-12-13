# DOOM — Raycasting Engine

Klasyczna gra FPS w stylu Doom, napisana od zera w C++ z użyciem raycastingu DDA i SDL2.

## 🎮 Funkcje

- **Raycasting DDA** — renderowanie pseudo-3D w czasie rzeczywistym
- **11 typów tekstur** — kamień, cegła, metal, drewno, beton, kraty, drzwi, narożniki, wysoka ściana, lawa
- **9 typów przeciwników** — Pinky, Caco, Imp, Demon, Baron, Knight, Berserk, Cyborg
- **7 broni** — pięść, pistolet, shotgun, chaingun, launcher rakiet, plazma, BFG
- **AI przeciwników** — wykrywanie, śledzenie, atak, pathfinding
- **Pociski** — rakiety i pociski plazmowe z kolizjami
- **Pickupy** — zdrowie, pancerz, amunicja
- **Proceduralne tekstury** — generowane w kodzie (szum, cegły, metal...)
- **Proceduralne dźwięki** — strzały, trafienia, śmierć, pickupy
- **HUD** — HP, pancerz, amunicja, liczba zabójstw, FPS
- **Minimapka** — podgląd mapy z pozycją gracza i wrogów

## 🛠 Budowanie

### Wymagania

- C++17 compiler (g++ 9+, clang 10+)
- [SDL2](https://www.libsdl.org/) + SDL2_mixer + SDL2_ttf

### Kompilacja na Linux (Ubuntu/Debian)

```bash
sudo apt install -y libsdl2-dev libsdl2-mixer-dev libsdl2-ttf-dev g++ cmake

cmake -B build
cmake --build build
```

### Kompilacja na macOS (Homebrew)

```bash
brew install sdl2 sdl2_mixer sdl2_ttf cmake

cmake -B build
cmake --build build
```

### Kompilacja na Windows (MSVC)

```powershell
# Zainstaluj SDL2, SDL2_mixer, SDL2_ttf via vcpkg
vcpkg install sdl2 sdl2-mixer sdl2-ttf

cmake -B build -DCMAKE_TOOLCHAIN_FILE=<vcpkg>/scripts/buildsystems/vcpkg.cmake
cmake --build build --config Release
```

## 🕹 Sterowanie

| Klawisz | Akcja |
|---------|-------|
| **W / ↑** | Idź do przodu |
| **S / ↓** | Idź do tyłu |
| **A / ←** | Skręć w lewo |
| **D / →** | Skręć w prawo |
| **Myszka** | Obracaj kamerą |
| **Spacja / Lewy Przycisk Myszy** | Strzał |
| **1** | Pięść |
| **2** | Pistolet |
| **3** | Shotgun |
| **4** | Chaingun |
| **5** | Launcher rakiet |
| **6** | Plazma |
| **7** | BFG |
| **P** | Pauza |
| **R** | Restart (od nowa) |
| **ESC** | Zamknij grę |

## 📁 Struktura projektu

```
include/
├── defines.h      # Stałe, enumeracje (broń, ściany, wrogowie)
├── player.h       # Gracz: pozycja, zdrowie, broń
├── map.h          # Mapa 32x32, ściany, spawny
├── renderer.h     # SDL2 renderer, pomocnicze funkcje rysowania
├── raycaster.h    # DDA raycasting, sprite casting
├── entities.h     # Przeciwnicy, pociski, pickupy
├── textures.h     # Proceduralne generowanie tekstur
├── sound.h        # Proceduralne generowanie dźwięków
└── game.h         # Główna klasa gry, pętla
src/
├── main.cpp       # Entry point
├── game.cpp       # Pętla gry, input, update, render, HUD
├── player.cpp     # Ruch gracza, kolizje
├── map.cpp        # Dane mapy, spawny wrogów/pickupów
├── renderer.cpp   # Implementacja SDL2 renderer
├── raycaster.cpp  # DDA + sprite casting (ściany, wrogowie, pociski)
├── textures.cpp   # Proceduralne tekstury ścian, wrogów, broni
├── sound.cpp      # Proceduralne dźwięki (Mix_QuickLoad_RAW)
└── entities.cpp   # AI przeciwników, pociski, pickupy
CMakeLists.txt     # Konfiguracja builda
README.md          # Ten plik
```

## 🔧 Architektura

### Raycasting (DDA)
Każda kolumna ekranu jest renderowana niezależnie:
1. Cast ray w kierunku kąta kamery
2. Algorytm DDA (Digital Differential Analyzer) znajduje pierwszą ścianę
3. Oblicza odległość i współrzędną tekstury
4. Rysuje kolumnę z cieniowaniem odległości
5. Sprite casting: wrogowie i pociski sortowane od najdalszego

### Proceduralne tekstury
Wszystkie tekstury generowane matematycznie w kodzie:
- **Ściany**: szum perlin, wzory cegieł, metali, desek, lawy
- **Przeciwnicy**: piksel-art z kolorem typowym i czerwonymi oczami
- **Broń**: proste kształty zbroi

### AI przeciwników
- **Detection**: raycast check od wroga do gracza
- **State machine**: IDLE → WALKING → ATTACKING → DYING → DEAD
- **Pathfinding**: proste steerowanie do gracza z omijaniem ścian
- **Typy**: każdy ma unikalne HP, damage, prędkość, zasięg

## 📝 Licencja

Public Domain — rób co chcesz.
