local WidgetContainer = require("ui/widget/container/widgetcontainer")
local UIManager = require("ui/uimanager")
local Event = require("ui/event")

-- Drive normal reader and KOSync events and observe the rendered position.
-- The test does not supply a digest or replace any KOReader network code.
local Observer = WidgetContainer:extend{ is_doc_only = true }

function Observer:record(name)
    local file = assert(io.open(os.getenv("YOMIKURA_KOREADER_POSITIONS"), "a"))
    file:write(name, " ", tostring(self.ui:getCurrentPage()), "\n")
    file:close()
end

function Observer:awaitPage(number, remaining, on_ready)
    if self.ui:getCurrentPage() == number then
        on_ready()
    elseif remaining > 0 then
        UIManager:scheduleIn(0.25, function()
            self:awaitPage(number, remaining - 1, on_ready)
        end)
    end
end

function Observer:onReaderReady()
    UIManager:scheduleIn(1, function()
        self:record("opened")
        self.ui:handleEvent(Event:new("KOSyncPullProgress"))
        self:awaitPage(2, 60, function()
            self:record("pulled")
            self.ui:handleEvent(Event:new("GotoPage", 3))
            self:awaitPage(3, 20, function()
                self:record("turned")
                self.ui:handleEvent(Event:new("KOSyncPushProgress"))
            end)
        end)
    end)
end

return Observer
