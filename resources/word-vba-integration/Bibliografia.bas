Attribute VB_Name = "modBibliografiaWord"
Option Explicit

Private Const API_BASE_URL As String = "http://127.0.0.1:23119/api/word"
Private Const TIMEOUT_SEGUNDOS As Long = 20

' Modos de Citação: "campos" (w:fldSimple / wdFieldAddin Zotero) ou "bookmarks" (ZOTERO_BREF_... Mendeley)
Private Const CHAVE_MODO_CITACAO As String = "ModoCincoBibliografia"

' ==============================================================================
' 1. CALLBACKS DA FAIXA DE OPÇÕES (RIBBON UI)
' ==============================================================================

Public Sub Ribbon_TestarConexao(control As IRibbonControl)
    On Error GoTo TratarErro
    Dim resposta As String
    Dim statusCod As Long
    
    resposta = EnviarRequisicaoHttp("GET", API_BASE_URL & "/ping", "", statusCod)
    
    If statusCod = 200 Then
        MsgBox "Conexão com o aplicativo Bibliografia estabelecida." & vbCrLf & vbCrLf & _
               "• Endereço: 127.0.0.1:23119" & vbCrLf & _
               "• Formato de Citações: " & ObterModoCitacao() & vbCrLf & _
               "• Diagnóstico Visual: Ativado (Grifos em Cores + Comentários Nativos)", _
               vbInformation, "Bibliografia Forense Word"
    Else
        MsgBox "O aplicativo Bibliografia respondeu com erro (HTTP " & statusCod & "):" & vbCrLf & resposta, _
               vbExclamation, "Aviso"
    End If
    Exit Sub

TratarErro:
    MsgBox "Não foi possível falar com o aplicativo Bibliografia (porta 23119)." & vbCrLf & _
           "Abra o aplicativo com a sua biblioteca e tente de novo." & vbCrLf & vbCrLf & _
           "Detalhes técnicos: " & Err.Description, vbCritical, "Erro de Conexão"
End Sub

Public Sub Ribbon_AuditarManuscrito(control As IRibbonControl)
    ExecutarAuditoriaComportamentoDuplo "todos"
End Sub

Public Sub Ribbon_ChecarEstiloIa(control As IRibbonControl)
    ExecutarAuditoriaComportamentoDuplo "estilo_ia"
End Sub

Public Sub Ribbon_ChecarCitacoesOrfas(control As IRibbonControl)
    ExecutarAuditoriaComportamentoDuplo "chamadas"
End Sub

Public Sub Ribbon_InserirCitacao(control As IRibbonControl)
    On Error GoTo TratarErro
    Dim resposta As String
    Dim statusCod As Long
    Dim termoBusca As String
    Dim modo As String
    Dim textoVisivel As String
    Dim campoPayload As String

    modo = ObterModoCitacao()
    If Selection.Type = wdSelectionNormal Then termoBusca = Trim(Selection.Text)

    Application.StatusBar = "Abrindo Seletor Rápido do aplicativo Bibliografia..."
    ' Chama o seletor interativo no Electron (90s de timeout para escolha multi-referência pelo autor)
    resposta = EnviarRequisicaoHttpComTimeout("POST", API_BASE_URL & "/seletor-citacao-interativo", _
                                             "{""termo"": " & EscaparJson(termoBusca) & ", ""modo"": " & EscaparJson(modo) & "}", _
                                             statusCod, 95)
    Application.StatusBar = ""

    If statusCod = 200 And Len(Trim(resposta)) > 0 Then
        textoVisivel = ExtrairCampoJson(resposta, "citacaoTexto")
        campoPayload = ExtrairCampoJson(resposta, "codigoCampo")
        If Len(Trim(textoVisivel)) = 0 Then textoVisivel = Trim(resposta)
        InserirCitacaoHibrida textoVisivel, modo, campoPayload
        ' A obra nova pode mudar o número ou a letra (2020a) das citações já escritas
        If modo = "campos" Then AtualizarCitacoes ActiveDocument, ExtrairCampoJson(resposta, "estilo")
    ElseIf statusCod <> 204 Then
        MsgBox "A citação não foi inserida (HTTP " & statusCod & "). Confira se o aplicativo Bibliografia está com uma biblioteca aberta.", vbInformation, "Citações"
    End If
    Exit Sub
TratarErro:
    Application.StatusBar = ""
    MsgBox "Erro ao inserir citação: " & Err.Description, vbCritical, "Erro"
End Sub

Public Sub Ribbon_AtualizarCampos(control As IRibbonControl)
    On Error GoTo TratarErro
    If AtualizarCitacoes(ActiveDocument) Then Ribbon_InserirBibliografia control
    Exit Sub
TratarErro:
    Application.StatusBar = ""
    MsgBox "Erro ao atualizar campos: " & Err.Description, vbCritical, "Erro"
End Sub

' Refaz todas as citações do documento juntas: só assim a numeração e as letras batem com a lista
Private Function AtualizarCitacoes(ByVal doc As Document, Optional ByVal estilo As String = "") As Boolean
    Dim campos As String, codigo As String, resposta As String, texto As String
    Dim blocos() As String
    Dim i As Long, k As Long, statusCod As Long

    For i = 1 To doc.Fields.Count
        codigo = Trim(doc.Fields(i).Code.Text)
        If InStr(codigo, "BIBLIOGRAFIA_ITEM") > 0 Then
            If Len(campos) > 0 Then campos = campos & ","
            campos = campos & "{""idx"":" & i & ",""codigo"":" & EscaparJson(codigo) & "}"
        End If
    Next i
    AtualizarCitacoes = True
    If Len(campos) = 0 Then Exit Function

    Application.StatusBar = "Atualizando as citações do documento..."
    resposta = EnviarRequisicaoHttp("POST", API_BASE_URL & "/atualizar-lote-campos", _
                                    "{""campos"": [" & campos & "], ""estilo"": " & EscaparJson(estilo) & "}", statusCod)
    Application.StatusBar = ""
    If statusCod <> 200 Then
        MsgBox "Falha ao atualizar campos (HTTP " & statusCod & ").", vbExclamation, "Bibliografia"
        AtualizarCitacoes = False
        Exit Function
    End If

    blocos = Split(resposta, "{""idx"":")
    For k = 1 To UBound(blocos)
        i = Val(blocos(k))
        texto = ExtrairCampoJson(blocos(k), "citacaoTexto")
        If i >= 1 And i <= doc.Fields.Count And Len(texto) > 0 Then EscreverCitacao doc.Fields(i), texto
    Next k
End Function

Public Sub Ribbon_InserirBibliografia(control As IRibbonControl)
    On Error GoTo TratarErro
    Dim resposta As String
    Dim statusCod As Long
    
    Application.StatusBar = "Gerando lista final de referências conforme ABNT / Vancouver..."
    resposta = EnviarRequisicaoHttp("GET", API_BASE_URL & "/gerar-bibliografia", "", statusCod)
    Application.StatusBar = ""
    
    If statusCod = 200 Then
        If Len(resposta) = 0 Then
            MsgBox "Nenhuma obra está marcada como Citada na biblioteca.", vbInformation, "Bibliografia"
            Exit Sub
        End If
        Dim rng As Range
        If ActiveDocument.Bookmarks.Exists("BIBLIOGRAFIA_REFERENCIAS_FINAL") Then
            Set rng = ActiveDocument.Bookmarks("BIBLIOGRAFIA_REFERENCIAS_FINAL").Range
        Else
            Set rng = ActiveDocument.Content
            rng.InsertParagraphAfter
            rng.InsertAfter "REFERÊNCIAS"
            rng.InsertParagraphAfter
            rng.Collapse wdCollapseEnd
        End If
        ' Trocar o texto apaga o marcador: recria sempre, para a próxima atualização achar a lista
        rng.Text = resposta
        ActiveDocument.Bookmarks.Add "BIBLIOGRAFIA_REFERENCIAS_FINAL", rng
        MsgBox "Lista de referências inserida ou atualizada no documento.", vbInformation, "Bibliografia"
    Else
        MsgBox "Falha ao gerar bibliografia: " & resposta, vbExclamation, "Aviso"
    End If
    Exit Sub
TratarErro:
    Application.StatusBar = ""
    MsgBox "Erro ao inserir referências: " & Err.Description, vbCritical, "Erro"
End Sub

Public Sub Ribbon_AlternarModoCitacao(control As IRibbonControl)
    Dim modoAtual As String
    modoAtual = ObterModoCitacao()
    
    If modoAtual = "campos" Then
        SalvarModoCitacao "bookmarks"
        MsgBox "Modo de Citação alterado para: TEXTO PURO COM BOOKMARKS (Padrão Mendeley/Zotero RTF)" & vbCrLf & _
               "Ideal para compartilhamento com Google Docs e LibreOffice.", vbInformation, "Configuração de Formato"
    Else
        SalvarModoCitacao "campos"
        MsgBox "Modo de Citação alterado para: CAMPOS NATIVOS DO WORD (w:fldSimple / wdFieldAddin)" & vbCrLf & _
               "Ideal para proteção contra edição acidental no Microsoft Word.", vbInformation, "Configuração de Formato"
    End If
End Sub

Public Sub Ribbon_LimparDestaques(control As IRibbonControl)
    If MsgBox("Deseja remover todos os grifos coloridos e comentários de auditoria do documento?", _
              vbYesNo + vbQuestion, "Limpar Destaques") = vbYes Then
        Application.ScreenUpdating = False
        ActiveDocument.Content.HighlightColorIndex = wdNoHighlight
        
        ' Remove comentários que foram criados pelo Auditor
        Dim i As Long
        For i = ActiveDocument.Comments.Count To 1 Step -1
            If ActiveDocument.Comments(i).Author = "Auditor Forense" Then ActiveDocument.Comments(i).Delete
        Next i
        Application.ScreenUpdating = True
        MsgBox "Destaques e comentários da auditoria limpos com sucesso.", vbInformation, "Limpeza Concluída"
    End If
End Sub

' ==============================================================================
' 2. AUDITORIA COM COMPORTAMENTO DUPLO: GRIFOS NO WORD + PAINEL DE DIAGNÓSTICO
' ==============================================================================

Private Sub ExecutarAuditoriaComportamentoDuplo(ByVal modulo As String)
    On Error GoTo TratarErro
    Dim doc As Document
    Dim textoDoc As String
    Dim payloadJson As String
    Dim resposta As String
    Dim statusCod As Long
    
    Set doc = ActiveDocument
    If doc Is Nothing Then Exit Sub
    
    textoDoc = doc.Content.Text
    If Len(Trim(textoDoc)) < 40 Then
        MsgBox "O documento precisa conter texto para ser auditado.", vbInformation, "Auditoria"
        Exit Sub
    End If
    
    Application.StatusBar = "Auditando o manuscrito no aplicativo Bibliografia..."
    Application.ScreenUpdating = False
    
    payloadJson = "{""texto"": " & EscaparJson(textoDoc) & ", ""modulo"": " & EscaparJson(modulo) & "}"
    resposta = EnviarRequisicaoHttp("POST", API_BASE_URL & "/auditar", payloadJson, statusCod)
    
    Application.ScreenUpdating = True
    Application.StatusBar = ""
    
    If statusCod = 200 Then
        ' Aplica grifos coloridos e comentários nativos no texto do Word
        ProcessarGrifosEComentarios doc, resposta
        
        ' Abre o Painel Lateral / Janela Web de Diagnóstico detalhado
        AbrirPainelDiagnosticoWeb
    Else
        MsgBox "Falha na auditoria (HTTP " & statusCod & "):" & vbCrLf & resposta, vbCritical, "Erro"
    End If
    Exit Sub

TratarErro:
    Application.ScreenUpdating = True
    Application.StatusBar = ""
    MsgBox "Erro durante a auditoria: " & Err.Description, vbCritical, "Falha"
End Sub

Private Sub ProcessarGrifosEComentarios(ByRef doc As Document, ByVal jsonRetorno As String)
    On Error Resume Next
    Dim totalAlertas As Long, semLugar As Long
    
    ' Parser simplificado do JSON retornado para localizar parágrafos e trechos
    ' O motor devolve lista de alertas com: {tipo, paragrafo, trecho, mensagem, gravidade}
    Dim linhas() As String
    linhas = Split(jsonRetorno, "{""tipo"":")
    
    Dim i As Long
    For i = 1 To UBound(linhas)
        Dim bloco As String
        bloco = linhas(i)
        
        Dim tipo As String, msg As String, trecho As String, gravidade As String
        Dim numParagrafo As Long
        
        tipo = ExtrairCampoJson(bloco, "tipo")
        msg = ExtrairCampoJson(bloco, "mensagem")
        trecho = ExtrairCampoJson(bloco, "trecho")
        gravidade = ExtrairCampoJson(bloco, "gravidade")
        numParagrafo = Val(ExtrairCampoJson(bloco, "paragrafo"))
        
        If numParagrafo > 0 And numParagrafo <= doc.Paragraphs.Count Then
            Dim rngParagrafo As Range
            Set rngParagrafo = doc.Paragraphs(numParagrafo).Range
            
            Dim rngAlvo As Range
            Set rngAlvo = rngParagrafo
            
            ' Se especificou trecho, tenta encontrar exatamente o trecho no parágrafo
            If Len(trecho) >= 10 Then
                With rngParagrafo.Find
                    .ClearFormatting
                    .Text = Left(trecho, 60)
                    .Forward = True
                    .Wrap = wdFindStop
                    If .Execute Then
                        Set rngAlvo = rngParagrafo.Duplicate
                    End If
                End With
            End If
            
            ' 1. Aplica a cor do grifo conforme a gravidade e o tipo
            Select Case LCase(gravidade)
                Case "critica", "alta"
                    rngAlvo.HighlightColorIndex = wdRed ' Vermelho: Alucinação IA, DOI inexistente, plágio
                Case "media"
                    rngAlvo.HighlightColorIndex = wdYellow ' Amarelo: Citação órfã, divergência de página
                Case "estilo_ia"
                    rngAlvo.HighlightColorIndex = wdViolet ' Violeta: Clichê de redação artificial
                Case Else
                    rngAlvo.HighlightColorIndex = wdTurquoise
            End Select
            
            ' 2. Insere Comentário Nativo do Word com o diagnóstico e prompt de correção
            Dim novoComentario As Comment
            Set novoComentario = doc.Comments.Add(Range:=rngAlvo, Text:=msg & vbCrLf & vbCrLf & _
                                                 "Detalhes no painel de diagnóstico e na tela Auditoria do aplicativo Bibliografia.")
            novoComentario.Author = "Auditor Forense"
            novoComentario.Initial = "IA"
            
            totalAlertas = totalAlertas + 1
        Else
            semLugar = semLugar + 1
        End If
    Next i
    
    MsgBox "Auditoria concluída." & vbCrLf & vbCrLf & _
           "• Grifadas e comentadas no texto: " & totalAlertas & vbCrLf & _
           "• Só no painel, sem lugar definido no texto: " & semLugar, vbInformation, "Resultado da Auditoria"
End Sub

Private Sub AbrirPainelDiagnosticoWeb()
    On Error Resume Next
    ' Aciona a abertura da interface de diagnóstico detalhado
    Dim sh As Object
    Set sh = CreateObject("WScript.Shell")
    sh.Run "http://127.0.0.1:23119/painel-auditoria", 1, False
End Sub

' ==============================================================================
' 3. FORMATO HÍBRIDO DE CITAÇÃO: CAMPOS NATIVOS WORD (ZOTERO) E BOOKMARKS (MENDELEY)
' ==============================================================================

Private Sub InserirCitacaoHibrida(ByVal textoCitacao As String, ByVal modo As String, Optional ByVal codigoCampo As String = "")
    Dim rng As Range
    Set rng = Selection.Range
    rng.Collapse wdCollapseEnd

    If modo = "campos" Then
        ' Formato 1: Campo Nativo do Word (wdFieldAddin no padrão Zotero)
        Dim instrucao As String
        If Len(Trim(codigoCampo)) > 0 Then
            instrucao = codigoCampo
        Else
            instrucao = "BIBLIOGRAFIA_ITEM " & textoCitacao
        End If
        Set rng = NovaCitacao(rng, instrucao, textoCitacao).Result
        rng.SetRange rng.End + 1, rng.End + 1
    Else
        ' Formato 2: Texto Puro com Bookmark delimitador (Padrão ZOTERO_BREF_ / Mendeley)
        Dim nomeBookmark As String
        nomeBookmark = "BIB_BREF_" & Hex(CLng(Timer * 100)) & "_" & Int(Rnd * 1000)

        rng.Text = textoCitacao
        ActiveDocument.Bookmarks.Add nomeBookmark, rng
    End If

    Selection.SetRange rng.End, rng.End
End Sub

' Fields.Add do tipo ADDIN cria um campo sem lugar para o texto, que fica solto ao lado e se repete
' a cada atualização. O campo QUOTE tem esse lugar; depois basta trocar o código.
Private Function NovaCitacao(ByVal rng As Range, ByVal codigo As String, ByVal texto As String) As Field
    Set NovaCitacao = rng.Fields.Add(rng, wdFieldQuote, """x""", False)
    NovaCitacao.Code.Text = " ADDIN " & codigo & " "
    NovaCitacao.Result.Text = texto
End Function

Private Sub EscreverCitacao(ByVal fld As Field, ByVal texto As String)
    If Len(fld.Result.Text) > 0 Then
        fld.Result.Text = texto
        Exit Sub
    End If

    ' Campo criado por versão antiga: apaga o texto solto ao lado, com as repetições, e refaz o campo
    Dim doc As Document, rng As Range, codigo As String, solto As String, inicio As Long
    Set doc = fld.Code.Document
    codigo = Trim(Replace(Replace(fld.Code.Text, "\* MERGEFORMAT", ""), "ADDIN ", ""))
    inicio = fld.Code.Start - 1
    Set rng = doc.Range(fld.Code.End + 1, doc.Content.End)
    If rng.End > rng.Start + 4000 Then rng.End = rng.Start + 4000
    solto = CitacoesNoInicio(rng.Text)
    rng.End = rng.Start + Len(solto)
    If Len(solto) > 0 And rng.Text = solto Then rng.Delete
    fld.Delete
    NovaCitacao doc.Range(inicio, inicio), codigo, texto
End Sub

' Citações coladas no começo do texto: "(Silva, 2020)(Silva, 2020) mostra" devolve as duas
Private Function CitacoesNoInicio(ByVal texto As String) As String
    Dim p As Long, fim As Long, parte As String
    p = 1
    Do
        fim = 0
        If Mid(texto, p, 1) = "(" Then fim = InStr(p, texto, ")")
        If Mid(texto, p, 1) = "[" Then fim = InStr(p, texto, "]")
        If fim = 0 Then Exit Do
        parte = Mid(texto, p, fim - p + 1)
        If Not (parte Like "(*####*" Or parte Like "(*s.d.*" Or parte Like "(*s. d.*" Or parte Like "[[]#*") Then Exit Do
        p = fim + 1
    Loop
    CitacoesNoInicio = Left(texto, p - 1)
End Function

Private Function ObterModoCitacao() As String
    On Error Resume Next
    Dim modo As String
    modo = GetSetting("BibliografiaWord", "Config", CHAVE_MODO_CITACAO, "campos")
    If modo <> "campos" And modo <> "bookmarks" Then modo = "campos"
    ObterModoCitacao = modo
End Function

Private Sub SalvarModoCitacao(ByVal novoModo As String)
    SaveSetting "BibliografiaWord", "Config", CHAVE_MODO_CITACAO, novoModo
End Sub

' ==============================================================================
' 4. MOTOR HTTP WINHTTP 5.1 & UTILITÁRIOS UTF-8
' ==============================================================================

Private Function EnviarRequisicaoHttp(ByVal metodo As String, ByVal url As String, _
                                     ByVal corpoPost As String, ByRef statusOut As Long) As String
    EnviarRequisicaoHttp = EnviarRequisicaoHttpComTimeout(metodo, url, corpoPost, statusOut, TIMEOUT_SEGUNDOS)
End Function

Private Function EnviarRequisicaoHttpComTimeout(ByVal metodo As String, ByVal url As String, _
                                               ByVal corpoPost As String, ByRef statusOut As Long, _
                                               ByVal timeoutSeg As Long) As String
    Dim http As Object
    Set http = CreateObject("WinHttp.WinHttpRequest.5.1")

    http.Open metodo, url, False
    http.SetTimeouts timeoutSeg * 1000, timeoutSeg * 1000, _
                      timeoutSeg * 1000, timeoutSeg * 1000

    http.SetRequestHeader "Content-Type", "application/json; charset=utf-8"
    http.SetRequestHeader "User-Agent", "BibliografiaWordPlugin/2.0 (Windows 365 Desktop)"

    If metodo = "POST" And Len(corpoPost) > 0 Then
        Dim bytesCorpo() As Byte
        bytesCorpo = ConverterParaUtf8(corpoPost)
        http.Send bytesCorpo
    Else
        http.Send
    End If

    statusOut = http.Status
    EnviarRequisicaoHttpComTimeout = http.ResponseText
End Function

Private Function ConverterParaUtf8(ByVal texto As String) As Byte()
    Dim stm As Object
    Set stm = CreateObject("ADODB.Stream")
    stm.Type = 2
    stm.Charset = "utf-8"
    stm.Open
    stm.WriteText texto
    stm.Position = 0
    stm.Type = 1
    stm.Position = 3 ' pula a marca BOM, que invalidaria o JSON
    ConverterParaUtf8 = stm.Read
    stm.Close
End Function

Private Function EscaparJson(ByVal txt As String) As String
    Dim s As String
    s = txt
    s = Replace(s, "\", "\\")
    s = Replace(s, """", "\""")
    s = Replace(s, vbCrLf, "\n")
    s = Replace(s, vbCr, "\n")
    s = Replace(s, vbLf, "\n")
    s = Replace(s, vbTab, "\t")
    ' Tabelas, notas, imagens e quebras de página viram caracteres de controle, proibidos em JSON
    Dim i As Long
    For i = 0 To 31
        s = Replace(s, Chr(i), " ")
    Next i
    EscaparJson = """" & s & """"
End Function

Private Function ExtrairCampoJson(ByVal json As String, ByVal campo As String) As String
    Dim p As Long, c As String, valor As String, ehTexto As Boolean
    p = InStr(json, """" & campo & """:")
    If p = 0 Then Exit Function

    p = p + Len(campo) + 3
    Do While Mid(json, p, 1) = " "
        p = p + 1
    Loop
    ehTexto = (Mid(json, p, 1) = """")
    If ehTexto Then p = p + 1

    Do While p <= Len(json)
        c = Mid(json, p, 1)
        If ehTexto Then
            If c = """" Then Exit Do
            If c = "\" Then
                p = p + 1
                c = Mid(json, p, 1)
                Select Case c
                    Case "n", "r", "t", "b", "f"
                        c = " "
                    Case "u"
                        c = ChrW(CLng("&H" & Mid(json, p + 1, 4)))
                        p = p + 4
                End Select
            End If
        ElseIf c = "," Or c = "}" Or c = "]" Then
            Exit Do
        End If
        valor = valor & c
        p = p + 1
    Loop
    ExtrairCampoJson = Trim(valor)
End Function
