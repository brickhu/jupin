const colors = defineVars(
  "Colors",
  {
    "Page/1": "#FFFFFF",
    "Page/2": "#EEEEEF",
    "Page/3": "#DDDDDD",
    "Page/on": "#111111",
    "Primary/DEFAULT": "#3B3127",
    "Primary/weak": "#56504A",
    "Primary/strong": "#28231D",
    "Primary/on": "#FAF3EC",
    "Accent/DEFAULT": "#F88800",
    "Accent/strong": "#E37C00",
    "Accent/on": "#FDF1E3"
  },
  { mode: "light" }
)
const numbers = defineVars("Numbers", {
  "Spacing/0": 0,
  "Spacing/1": 4,
  "Spacing/2": 8,
  "Spacing/3": 12,
  "Spacing/4": 16,
  "Spacing/5": 20,
  "Spacing/6": 24,
  "fontSize/xs": 12,
  "fontSize/sm": 14,
  "fontSize/md": 16,
  "fontSize/lg": 18,
  "fontSize/xl": 20,
  "fontSize/xxs": 10,
  "borderRadius/md": 12,
  "borderRadius/lg": 16,
  "borderRadius/full": 9999,
  "Leading/tight": 16,
  "Leading/normal": 17.600000381469727,
  "Leading/loose": 24,
  "Size/0.5n": 8,
  "Size/2.25n": 36
})
const dark = defineMode(colors, "dark", {
  "Page/1": "#111111",
  "Page/2": "#222222",
  "Page/3": "#333333",
  "Page/on": "#EEEEEE",
  "Primary/DEFAULT": "#BFB0A0",
  "Primary/weak": "#A69C92",
  "Primary/strong": "#DECFBF",
  "Primary/on": "#1F1C19",
  "Accent/strong": "#FA9D2C"
})

return <Frame name="个人主页 · 访客视角" y={170} flex="col" w={390} bg={colors["Page/1"]}>
  <Frame name="导航栏" w="fill" h={88} bg={colors["Page/1"]}>
    <Text name="状态栏时间" x={27} y={12} color={colors["Page/on"]} weight={600} lineHeight={numbers["Leading/loose"]} letterSpacing={-0.3} size={numbers["fontSize/sm"]}>9:41</Text>
    <Icon name="lucide:signal" size={24} color="#111111" />
    <Icon name="lucide:wifi" size={24} color="#111111" />
    <Icon name="lucide:battery-full" size={24} color="#111111" />
    <Frame name="返回热区" x={12} y={46} w={44} h={44}>
      <Vector name="arrow-left" x={10} y={10} w={24} h={24} bg={colors["Primary/strong"]} paths={[
        {
          windingRule: "NONZERO",
          data: "M11.707 5.70703L6.41406 11L20 11L20 13L6.41406 13L11.707 18.293L10.293 19.707L2.58594 12L10.293 4.29297L11.707 5.70703Z"
        }
      ]} />
    </Frame>
    <Text name="页面标题" y={54} w={390} color={colors["Primary/strong"]} size={numbers["fontSize/lg"]} font="PingFang SC" weight={600} textAlign="center" lineHeight={numbers["Leading/loose"]}>个人主页</Text>
    <Frame name="微信胶囊" x={297} y={50} w={87} h={32} bg={colors["Page/1"]} stroke={colors["Page/3"]} rounded={numbers["borderRadius/lg"]}>
      <Ellipse name="更多点 1" x={16} y={14.25} w={3.5} h={3.5} bg={colors["Page/on"]} />
      <Ellipse name="更多点 2" x={24} y={14.25} w={3.5} h={3.5} bg={colors["Page/on"]} />
      <Ellipse name="更多点 3" x={32} y={14.25} w={3.5} h={3.5} bg={colors["Page/on"]} />
      <Rectangle name="胶囊分隔" x={45} y={7} w={1} h={18} bg={colors["Page/3"]} />
      <Ellipse name="关闭外圈" x={57} y={9} w={14} h={14} stroke={colors["Page/on"]} strokeWidth={1.5} />
      <Ellipse name="关闭内点" x={61.5} y={13.5} w={5} h={5} bg={colors["Page/on"]} />
    </Frame>
  </Frame>
  <Frame name="内容" flex="col" w="fill" gap={numbers["Spacing/6"]} pt={numbers["Spacing/4"]} pr={numbers["Spacing/6"]} pb={numbers["Spacing/6"]} pl={numbers["Spacing/6"]}>
    <Frame name="身份区" flex="col" w="fill" gap={numbers["Spacing/4"]}>
      <Frame name="身份" flex="row" w="fill" gap={numbers["Spacing/4"]} items="center">
        <Ellipse name="头像" w={64} h={64} fills={[
          {
            type: "IMAGE",
            visible: true,
            opacity: 1,
            color: { r: 0, g: 0, b: 0, a: 1 },
            imageScaleMode: "FILL",
            imageHash: "c615a6b80676c8fe30a49839ddc1cc3e87aab96e"
          }
        ]} stroke={colors["Page/3"]} />
        <Frame name="姓名与简介" flex="col" grow={1} gap={numbers["Spacing/1"]}>
          <Text name="昵称" color={colors["Primary/strong"]} size={numbers["fontSize/xl"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/loose"]}>小满</Text>
          <Frame name="关注数" flex="row" gap={numbers["Spacing/5"]} items="center">
            <Text color={colors["Primary/weak"]} size={numbers["fontSize/xs"]} font="PingFang SC" lineHeight={numbers["Leading/tight"]}>关注 <Span size={14} font="Inter" weight={600} color="#28231D">12</Span></Text>
            <Text color={colors["Primary/weak"]} size={numbers["fontSize/xs"]} font="PingFang SC" lineHeight={numbers["Leading/tight"]}>粉丝 <Span size={14} font="Inter" weight={600} color="#28231D">34</Span></Text>
          </Frame>
        </Frame>
        <Frame name="关注按钮" flex="row" h={numbers["Size/2.25n"]} justify="center" items="center" bg={colors["Accent/DEFAULT"]} rounded={numbers["borderRadius/full"]} py={0} px={numbers["Spacing/5"]}>
          <Text color={colors["Primary/on"]} font="PingFang SC" weight={600} size={numbers["fontSize/sm"]}>关注</Text>
        </Frame>
      </Frame>
    </Frame>
    <Frame name="近 7 天积分 · 卡片" flex="col" w="fill" gap={numbers["Spacing/3"]} bg={colors["Page/2"]} rounded={numbers["borderRadius/md"]} p={numbers["Spacing/5"]}>
      <Frame name="图表标题行" flex="row" w="fill" justify="between" items="center">
        <Text name="图表标题" color={colors["Primary/DEFAULT"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/normal"]} letterSpacing={0.3} size={numbers["fontSize/sm"]}>近 7 日表现</Text>
        <Text name="与前期对比" color={colors["Accent/strong"]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/tight"]}>？</Text>
      </Frame>
      <Frame name="折线图" w={302} h={146}>
        <Rectangle name="网格 90" x={30} y={10} w={268} h={1} bg={colors["Page/2"]} />
        <Rectangle name="网格 60" x={30} y={48} w={268} h={1} bg={colors["Page/2"]} />
        <Rectangle name="网格 30" x={30} y={86} w={268} h={1} bg={colors["Page/2"]} />
        <Rectangle name="网格 0" x={30} y={124} w={268} h={1} bg={colors["Page/3"]} />
        <Text name="纵轴 90" y={2} w={22} color={colors["Page/on"]} opacity={0.6} size={numbers["fontSize/xxs"]} textAlign="right" lineHeight={numbers["Leading/tight"]}>90</Text>
        <Text name="纵轴 60" y={40} w={22} color={colors["Page/on"]} opacity={0.6} size={numbers["fontSize/xxs"]} textAlign="right" lineHeight={numbers["Leading/tight"]}>60</Text>
        <Text name="纵轴 30" y={78} w={22} color={colors["Page/on"]} opacity={0.6} size={numbers["fontSize/xxs"]} textAlign="right" lineHeight={numbers["Leading/tight"]}>30</Text>
        <Text name="纵轴 0" y={116} w={22} color={colors["Page/on"]} opacity={0.6} size={numbers["fontSize/xxs"]} textAlign="right" lineHeight={numbers["Leading/tight"]}>0</Text>
        <Vector name="前 7 天 · 折线" w={302} h={146} stroke={colors["Primary/weak"]} strokeWidth={2} strokeCap="round" strokeJoin="round" opacity={0.35} paths={[
          {
            windingRule: "NONE",
            data: "M30 75.87L74.67 83.47L119.33 73.33L164 86L208.67 88.53L253.33 35.33L298 60.67"
          }
        ]} />
        <Ellipse name="前 7 天 · 点 0" x={27} y={72.86666666666667} w={6} h={6} bg={colors["Primary/weak"]} opacity={0.35} />
        <Ellipse name="前 7 天 · 点 1" x={71.66666666666666} y={80.46666666666667} w={6} h={6} bg={colors["Primary/weak"]} opacity={0.35} />
        <Ellipse name="前 7 天 · 点 2" x={116.33333333333333} y={70.33333333333334} w={6} h={6} bg={colors["Primary/weak"]} opacity={0.35} />
        <Ellipse name="前 7 天 · 点 3" x={161} y={83} w={6} h={6} bg={colors["Primary/weak"]} opacity={0.35} />
        <Ellipse name="前 7 天 · 点 4" x={205.66666666666666} y={85.53333333333333} w={6} h={6} bg={colors["Primary/weak"]} opacity={0.35} />
        <Ellipse name="前 7 天 · 点 5" x={250.33333333333334} y={32.33333333333333} w={6} h={6} bg={colors["Primary/weak"]} opacity={0.35} />
        <Ellipse name="前 7 天 · 点 6" x={295} y={57.666666666666664} w={6} h={6} bg={colors["Primary/weak"]} opacity={0.35} />
        <Vector name="近 7 天 · 折线" w={302} h={146} stroke={colors["Accent/DEFAULT"]} strokeWidth={2.5} strokeCap="round" strokeJoin="round" paths={[
          {
            windingRule: "NONE",
            data: "M30 93.6L74.67 73.33L119.33 83.47L164 65.73L208.67 83.47L253.33 25.2L298 30.27"
          }
        ]} />
        <Ellipse name="近 7 天 · 点 0" x={26} y={89.6} w={8} h={8} bg={colors["Accent/DEFAULT"]} stroke={colors["Accent/on"]} strokeWidth={1.5} />
        <Ellipse name="近 7 天 · 点 1" x={70.66666666666666} y={69.33333333333334} w={8} h={8} bg={colors["Accent/DEFAULT"]} stroke={colors["Accent/on"]} strokeWidth={1.5} />
        <Ellipse name="近 7 天 · 点 2" x={115.33333333333333} y={79.46666666666667} w={8} h={8} bg={colors["Accent/DEFAULT"]} stroke={colors["Accent/on"]} strokeWidth={1.5} />
        <Ellipse name="近 7 天 · 点 3" x={160} y={61.733333333333334} w={8} h={8} bg={colors["Accent/DEFAULT"]} stroke={colors["Accent/on"]} strokeWidth={1.5} />
        <Ellipse name="近 7 天 · 点 4" x={204.66666666666666} y={79.46666666666667} w={8} h={8} bg={colors["Accent/DEFAULT"]} stroke={colors["Accent/on"]} strokeWidth={1.5} />
        <Ellipse name="近 7 天 · 点 5" x={249.33333333333334} y={21.200000000000003} w={8} h={8} bg={colors["Accent/DEFAULT"]} stroke={colors["Accent/on"]} strokeWidth={1.5} />
        <Ellipse name="近 7 天 · 点 6" x={294} y={26.266666666666666} w={8} h={8} bg={colors["Accent/DEFAULT"]} stroke={colors["Accent/on"]} strokeWidth={1.5} />
        <Ellipse name="今天 · 外圈" x={289} y={21.266666666666666} w={18} h={18} stroke={colors["Accent/DEFAULT"]} strokeWidth={1.5} opacity={0.35} />
        <Text name="星期 六" x={14} y={130} w={32} color={colors["Primary/weak"]} opacity={0.65} size={numbers["fontSize/xxs"]} font="PingFang SC" textAlign="center" lineHeight={numbers["Leading/tight"]}>六</Text>
        <Text name="星期 日" x={58.66666666666666} y={130} w={32} color={colors["Primary/weak"]} opacity={0.65} size={numbers["fontSize/xxs"]} font="PingFang SC" textAlign="center" lineHeight={numbers["Leading/tight"]}>日</Text>
        <Text name="星期 一" x={103.33333333333333} y={130} w={32} color={colors["Primary/weak"]} opacity={0.65} size={numbers["fontSize/xxs"]} font="PingFang SC" textAlign="center" lineHeight={numbers["Leading/tight"]}>一</Text>
        <Text name="星期 二" x={148} y={130} w={32} color={colors["Primary/weak"]} opacity={0.65} size={numbers["fontSize/xxs"]} font="PingFang SC" textAlign="center" lineHeight={numbers["Leading/tight"]}>二</Text>
        <Text name="星期 三" x={192.66666666666666} y={130} w={32} color={colors["Primary/weak"]} opacity={0.65} size={numbers["fontSize/xxs"]} font="PingFang SC" textAlign="center" lineHeight={numbers["Leading/tight"]}>三</Text>
        <Text name="星期 四" x={237.33333333333334} y={130} w={32} color={colors["Primary/weak"]} opacity={0.65} size={numbers["fontSize/xxs"]} font="PingFang SC" textAlign="center" lineHeight={numbers["Leading/tight"]}>四</Text>
        <Text name="星期 五" x={282} y={130} w={32} color={colors["Accent/strong"]} size={numbers["fontSize/xxs"]} font="PingFang SC" weight={600} textAlign="center" lineHeight={numbers["Leading/tight"]}>五</Text>
      </Frame>
      <Frame name="图例" flex="col" w="fill" gap={numbers["Spacing/0"]}>
        <Frame name="图例 · 近 7 天" flex="row" w="fill" justify="between" items="center">
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Ellipse w={numbers["Size/0.5n"]} h={numbers["Size/0.5n"]} bg={colors["Accent/DEFAULT"]} />
            <Text color={colors["Primary/DEFAULT"]} size={numbers["fontSize/xs"]} font="PingFang SC" lineHeight={numbers["Leading/normal"]}>小满</Text>
          </Frame>
          <Text color={colors["Primary/strong"]} size={numbers["fontSize/xs"]} weight={600} lineHeight={numbers["Leading/loose"]} fontFeatures={{ tnum: true }}><Span color="#111111">326</Span><Span font="PingFang SC" weight={400} color="#111111"> 分</Span></Text>
        </Frame>
        <Frame name="图例 · 前 7 天" flex="row" w="fill" justify="between" items="center">
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Ellipse w={numbers["Size/0.5n"]} h={numbers["Size/0.5n"]} bg={colors["Primary/weak"]} opacity={0.35} />
            <Text color={colors["Primary/DEFAULT"]} size={numbers["fontSize/xs"]} font="PingFang SC" lineHeight={numbers["Leading/normal"]}>你</Text>
          </Frame>
          <Text color={colors["Primary/weak"]} size={numbers["fontSize/md"]} weight={600} lineHeight={numbers["Leading/loose"]} fontFeatures={{ tnum: true }}><Span size={12} color="#111111">326 </Span><Span size={12} weight={400} color="#111111">分</Span></Text>
        </Frame>
      </Frame>
    </Frame>
    <Frame name="累计" flex="col" w="fill" gap={numbers["Spacing/3"]}>
      <Text name="小标题 · 累计" color={colors["Primary/weak"]} opacity={0.72} size={numbers["fontSize/xs"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/tight"]} letterSpacing={1.2}>概要</Text>
      <Frame flex="row" w="fill" justify="between">
        <Frame name="Frame 112" flex="row" w={108} gap={4} items="center" py={8} px={12} bg={colors["Page/2"]} rounded={8}>
          <Frame name="Frame 112" flex="col" w={84} grow={1} gap={4} justify="center">
            <Text fills={[solid("#000000", { opacity: 0.5 })]} size={12} font="Noto Sans SC" lineHeight={16} fontFeatures={{ liga: true, calt: true }}>听读</Text>
            <Frame name="Frame 111" flex="row" w="fill" gap={12} justify="between" items="center">
              <Text color="#000000" size={20} font="Noto Sans SC" lineHeight={28} fontFeatures={{ liga: true, calt: true }}>9<Span size={12} fills={[solid("#000000", { opacity: 0.5 })]} textDecorationThickness={0} textUnderlineOffset={0} fontFeatures={{
                  liga: true,
                  calt: true,
                  dlig: false,
                  hlig: false,
                  ordn: false,
                  zero: false
                }}>句</Span></Text>
              <Text color="#000000" size={20} font="Noto Sans SC" lineHeight={28} fontFeatures={{ liga: true, calt: true }}>💬</Text>
            </Frame>
          </Frame>
        </Frame>
        <Frame name="Frame 112" flex="row" w={108} gap={4} items="center" py={8} px={12} bg={colors["Page/2"]} rounded={8}>
          <Frame name="Frame 112" flex="col" w={84} grow={1} gap={4} justify="center">
            <Text fills={[solid("#000000", { opacity: 0.5 })]} size={12} font="Noto Sans SC" lineHeight={16} fontFeatures={{ liga: true, calt: true }}>积分</Text>
            <Frame name="Frame 111" flex="row" w="fill" gap={12} justify="between" items="center">
              <Text color="#000000" size={20} font="Noto Sans SC" lineHeight={28} fontFeatures={{ liga: true, calt: true }}>9.9<Span size={12} fills={[solid("#000000", { opacity: 0.5 })]} textDecorationThickness={0} textUnderlineOffset={0} fontFeatures={{
                  liga: true,
                  calt: true,
                  dlig: false,
                  hlig: false,
                  ordn: false,
                  zero: false
                }}>k</Span></Text>
              <Text color="#000000" size={20} font="Noto Sans SC" lineHeight={28} fontFeatures={{ liga: true, calt: true }}>⭐</Text>
            </Frame>
          </Frame>
        </Frame>
        <Frame name="Frame 112" flex="row" w={108} gap={4} items="center" py={8} px={12} bg={colors["Page/2"]} rounded={8}>
          <Frame name="Frame 112" flex="col" w={84} grow={1} gap={4} justify="center">
            <Text fills={[solid("#000000", { opacity: 0.5 })]} size={12} font="Noto Sans SC" lineHeight={16} fontFeatures={{ liga: true, calt: true }}>连战</Text>
            <Frame name="Frame 111" flex="row" w="fill" gap={12} justify="between" items="center">
              <Text color="#000000" size={20} font="Noto Sans SC" lineHeight={28} fontFeatures={{ liga: true, calt: true }}>9<Span size={12} fills={[solid("#000000", { opacity: 0.5 })]} textDecorationThickness={0} textUnderlineOffset={0} fontFeatures={{
                  liga: true,
                  calt: true,
                  dlig: false,
                  hlig: false,
                  ordn: false,
                  zero: false
                }}>天</Span></Text>
              <Text color="#000000" size={20} font="Noto Sans SC" lineHeight={28} fontFeatures={{ liga: true, calt: true }}>🔥</Text>
            </Frame>
          </Frame>
        </Frame>
      </Frame>
    </Frame>
    <Frame name="最佳战绩" flex="col" w="fill" gap={numbers["Spacing/3"]} p={numbers["Spacing/1"]}>
      <Frame name="金句参与统计 · 等级条" flex="col" w="fill" gap={numbers["Spacing/4"]}>
        <Frame name="等级 · A1" flex="row" w="fill" gap={numbers["Spacing/2"]} justify="between" items="center">
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text w={numbers["Spacing/6"]} color={colors["Primary/strong"]} weight={600} lineHeight={numbers["Leading/loose"]} size={numbers["fontSize/sm"]}>A1</Text>
            <Rectangle name="柱" w={74} h={numbers["Spacing/2"]} bg="#F8AA4C" rounded={numbers["borderRadius/full"]} />
            <Text color={colors["Primary/strong"]} size={numbers["fontSize/xs"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/loose"]}><Span color="#111111">18 句</Span></Text>
          </Frame>
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>82.4 - 98.6</Text>
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>{">"}</Text>
          </Frame>
        </Frame>
        <Frame name="等级 · A1" flex="row" w="fill" gap={numbers["Spacing/2"]} justify="between" items="center">
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text w={numbers["Spacing/6"]} color={colors["Primary/strong"]} weight={600} lineHeight={numbers["Leading/loose"]} size={numbers["fontSize/sm"]}>A2</Text>
            <Rectangle name="柱" w={102} h={numbers["Spacing/2"]} bg="#F88800" rounded={numbers["borderRadius/full"]} />
            <Text color={colors["Primary/strong"]} size={numbers["fontSize/xs"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/loose"]}><Span color="#111111">18 句</Span></Text>
          </Frame>
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>82.4 - 98.6</Text>
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>{">"}</Text>
          </Frame>
        </Frame>
        <Frame name="等级 · A1" flex="row" w="fill" gap={numbers["Spacing/2"]} justify="between" items="center">
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text w={numbers["Spacing/6"]} color={colors["Primary/strong"]} weight={600} lineHeight={numbers["Leading/loose"]} size={numbers["fontSize/sm"]}>B1</Text>
            <Rectangle name="柱" w={102} h={numbers["Spacing/2"]} bg="#34C358" rounded={numbers["borderRadius/full"]} />
            <Text color={colors["Primary/strong"]} size={numbers["fontSize/xs"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/loose"]}><Span color="#111111">18 句</Span></Text>
          </Frame>
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>82.4 - 98.6</Text>
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>{">"}</Text>
          </Frame>
        </Frame>
        <Frame name="等级 · A1" flex="row" w="fill" gap={numbers["Spacing/2"]} justify="between" items="center">
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text w={numbers["Spacing/6"]} color={colors["Primary/strong"]} weight={600} lineHeight={numbers["Leading/loose"]} size={numbers["fontSize/sm"]}>B2</Text>
            <Rectangle name="柱" w={102} h={numbers["Spacing/2"]} bg="#21B99B" rounded={numbers["borderRadius/full"]} />
            <Text color={colors["Primary/strong"]} size={numbers["fontSize/xs"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/loose"]}><Span color="#111111">18 句</Span></Text>
          </Frame>
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>82.4 - 98.6</Text>
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>{">"}</Text>
          </Frame>
        </Frame>
        <Frame name="等级 · A1" flex="row" w="fill" gap={numbers["Spacing/2"]} justify="between" items="center">
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text w={numbers["Spacing/6"]} color={colors["Primary/strong"]} weight={600} lineHeight={numbers["Leading/loose"]} size={numbers["fontSize/sm"]}>C1</Text>
            <Rectangle name="柱" w={102} h={numbers["Spacing/2"]} bg="#CE5AF9" rounded={numbers["borderRadius/full"]} />
            <Text color={colors["Primary/strong"]} size={numbers["fontSize/xs"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/loose"]}><Span color="#111111">18 句</Span></Text>
          </Frame>
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>82.4 - 98.6</Text>
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>{">"}</Text>
          </Frame>
        </Frame>
        <Frame name="等级 · A1" flex="row" w="fill" gap={numbers["Spacing/2"]} justify="between" items="center">
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text w={numbers["Spacing/6"]} color={colors["Primary/strong"]} weight={600} lineHeight={numbers["Leading/loose"]} size={numbers["fontSize/sm"]}>C2</Text>
            <Rectangle name="柱" w={9} h={numbers["Spacing/2"]} bg="#9100C7" rounded={numbers["borderRadius/full"]} />
            <Text color={colors["Primary/strong"]} size={numbers["fontSize/xs"]} font="PingFang SC" weight={600} lineHeight={numbers["Leading/loose"]}><Span color="#111111">1 句</Span></Text>
          </Frame>
          <Frame flex="row" gap={numbers["Spacing/2"]} items="center">
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>{"82.4 "}</Text>
            <Text fills={[solid("#111111", { opacity: 0.5 })]} size={numbers["fontSize/xs"]} font="PingFang SC" weight="medium" lineHeight={numbers["Leading/loose"]} bind={{ "fills/0/color": colors["Page/on"] }}>{">"}</Text>
          </Frame>
        </Frame>
      </Frame>
    </Frame>
  </Frame>
</Frame>