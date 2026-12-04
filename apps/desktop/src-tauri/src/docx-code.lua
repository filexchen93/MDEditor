-- Only this bundled filter is executed. Document attributes remain scalar text;
-- no document-provided paths, Lua expressions or raw output are evaluated.
function Code(code)
  local original = code.attributes["md-code-text"]
  if original ~= nil then
    code.text = original
    code.attributes["md-code-text"] = nil
    return code
  end
end

function Div(block)
  if block.attributes["md-diagram-caption"] ~= "true" then return nil end
  local text = pandoc.utils.stringify(block):gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;")
  return pandoc.RawBlock("openxml", '<w:p><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:after="60"/></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">' .. text .. '</w:t></w:r></w:p>')
end

function Pandoc(doc)
  local result = pandoc.List()
  for index, block in ipairs(doc.blocks) do
    if block.t == "Div" and block.classes:includes("md-document-cover") then
      for _, child in ipairs(block.content) do result:insert(child) end
      if index < #doc.blocks then
        result:insert(pandoc.RawBlock("openxml", '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'))
      end
    else
      result:insert(block)
    end
  end
  doc.blocks = result
  return doc
end
