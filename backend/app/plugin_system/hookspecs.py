"""
Contratos formais de extensibilidade via Pluggy
Camada: Plugin System
"""

from typing import Any

import pluggy

PROJECT_NAME = "bibliografia"

hookspec = pluggy.HookspecMarker(PROJECT_NAME)


class BibliografiaHookSpecs:
    """Especificações de Hooks para o Sistema de Gestão e Auditoria Bibliográfica."""

    @hookspec
    def registrar_tipologias_documentais(self) -> list[dict[str, Any]]:
        """Retorna lista de dicionários definindo novos tipos de documentos aceitos pelo sistema."""

    @hookspec
    def ao_inicializar_banco(self, db_conn: Any) -> None:
        """Permite que o plugin crie ou atualize tabelas satélites no banco de dados SQLite/Postgres."""

    @hookspec
    def adicionar_extratores_metadados(self) -> list[Any]:
        """Retorna instâncias de classes de extratores bibliográficos (Translators)."""

    @hookspec
    def injetar_estilos_csl(self) -> list[dict[str, str]]:
        """Retorna caminhos de arquivos CSL especializados para formatação ABNT/Vancouver."""

    @hookspec
    def auditar_normativas_especificas(self, documento_texto: str) -> list[dict[str, Any]]:
        """Executa auditoria forense sobre o texto bruto do manuscrito para normas de domínio."""
