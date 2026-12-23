#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Lance cette application sur cet ordinateur et l'ouvre dans le navigateur.
#
#     python3 serveur.py
#     python3 serveur.py --port 9000
#     python3 serveur.py --host 0.0.0.0
#     python3 serveur.py --no-browser
#
# The Atelier of the Apps — Claude Roux, © NAVER Corp.
import argparse
import functools
import http.server
import os
import socket
import sys
import threading
import webbrowser

TITRE = "HP41"
OUVERTE = "Application ouverte à l'adresse :"
ARRET = "Pour l'arrêter : Ctrl+C, ou ferme cette fenêtre."
SANS_PORT = "Aucun port libre : essaie avec « --port 9000 »."
RESEAU = "Depuis un autre appareil du même réseau :"
# le site est dans docs/, à côté de ce fichier (le répertoire que publie GitHub Pages)
ICI = os.path.dirname(os.path.abspath(__file__))
if os.path.isfile(os.path.join(ICI, 'docs', 'index.html')):
    ICI = os.path.join(ICI, 'docs')


class Page(http.server.SimpleHTTPRequestHandler):
    # LispE est un fichier WebAssembly : le navigateur exige son type exact
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map)
    extensions_map.update({'.wasm': 'application/wasm', '.js': 'text/javascript', '.mjs': 'text/javascript',
                           '.json': 'application/json', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml'})

    def end_headers(self):
        # toujours la version du dossier, jamais une copie gardée par le navigateur
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *arguments):
        pass


def port_pris(port):
    """Vrai si un autre programme répond déjà sur ce port de l'ordinateur."""
    essai = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    essai.settimeout(0.3)
    try:
        return essai.connect_ex(('127.0.0.1', port)) == 0
    finally:
        essai.close()


def ouvre_serveur(hôte, premier, essais):
    """Le serveur, sur le premier port libre à partir de « premier »."""
    for port in range(premier, premier + essais):
        if port_pris(port):
            continue
        try:
            return http.server.ThreadingHTTPServer((hôte, port), functools.partial(Page, directory=ICI))
        except OSError:
            continue
    return None


def adresse_du_réseau():
    """L'adresse de cet ordinateur sur le réseau local, ou None."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))    # rien n'est envoyé : on lit seulement l'adresse choisie
        adresse = s.getsockname()[0]
        s.close()
        return adresse
    except OSError:
        return None


def main():
    options = argparse.ArgumentParser(description=TITRE)
    options.add_argument('--port', type=int, default=8000)
    options.add_argument('--host', default='127.0.0.1')
    options.add_argument('--no-browser', action='store_true')
    o = options.parse_args()
    serveur = ouvre_serveur(o.host, o.port, 50)
    if serveur is None:
        print(SANS_PORT)
        return 1
    port = serveur.server_address[1]
    adresse = 'http://localhost:%d/' % port
    print(TITRE)
    print(OUVERTE, adresse)
    if o.host not in ('127.0.0.1', 'localhost'):
        réseau = adresse_du_réseau()
        if réseau:
            print(RESEAU, 'http://%s:%d/' % (réseau, port))
    print(ARRET)
    if not o.no_browser:
        threading.Timer(0.6, webbrowser.open, [adresse]).start()
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        print()
    finally:
        serveur.server_close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
