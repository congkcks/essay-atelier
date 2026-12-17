# Original practice material written for the project. Not real examination content.
def make_original(add):
    source='original'
    for topic, prompts in {
      'Education': [
        ('agree_disagree','Secondary schools should teach students how to manage household finances before they graduate. To what extent do you agree or disagree?'),
        ('discussion','Some people favour group projects at university, whereas others prefer individual assessments. Discuss both views and give your own opinion.'),
        ('two_part','Many adults return to education after several years of employment. Why does this happen, and how can institutions support them?')],
      'Environment': [
        ('problem_solution','Many towns throw away large quantities of edible food each week. What causes this waste, and what measures could reduce it?'),
        ('agree_disagree','Local authorities should give priority to restoring natural habitats rather than building new public parks. To what extent do you agree or disagree?'),
        ('advantages_disadvantages','Some cities are replacing roadside parking with trees and cycle lanes. Do the advantages outweigh the disadvantages?')],
      'Technology': [
        ('discussion','Some believe that artificial intelligence should be used to give feedback on schoolwork, while others think only teachers should do this. Discuss both views and give your own opinion.'),
        ('two_part','More public services are available through mobile applications. Why is this trend occurring, and how might it affect people without smartphones?'),
        ('agree_disagree','Employers should allow workers to disconnect from work-related messaging outside office hours. To what extent do you agree or disagree?')],
      'Health': [
        ('problem_solution','People in some communities find it difficult to maintain regular physical activity. What are the main reasons, and how could these barriers be reduced?'),
        ('discussion','Some argue that public health campaigns should focus on individual behaviour, while others favour changes to the built environment. Discuss both views and give your own opinion.'),
        ('agree_disagree','Schools should provide practical lessons on preparing affordable meals. To what extent do you agree or disagree?')],
      'Work': [
        ('advantages_disadvantages','An increasing number of companies allow employees to choose their own working hours. Do the advantages outweigh the disadvantages?'),
        ('two_part','Workers increasingly change careers in the middle of their working lives. Why does this happen, and what challenges can it create?'),
        ('discussion','Some people value job security more than opportunities for promotion. Others have the opposite view. Discuss both views and give your own opinion.')],
      'Society': [
        ('agree_disagree','Community centres should provide more spaces for people from different generations to meet. To what extent do you agree or disagree?'),
        ('problem_solution','Some neighbourhoods have few places where teenagers can spend their free time. What problems can this cause, and what can communities do?'),
        ('two_part','Many people buy second-hand goods through online platforms. Why is this becoming common, and how does it affect local businesses?')],
      'Transport': [
        ('discussion','Some people think urban transport should prioritise pedestrians, while others believe reliable bus networks are more important. Discuss both views and give your own opinion.'),
        ('advantages_disadvantages','Some employers subsidise public transport for their staff instead of offering free car parking. Do the advantages outweigh the disadvantages?'),
        ('problem_solution','Residents of remote villages often face limited transport options. What difficulties does this create, and what practical solutions could help?')],
      'Culture': [
        ('agree_disagree','Museums should offer free access to their permanent collections. To what extent do you agree or disagree?'),
        ('two_part','Many small cinemas now compete with online streaming services. Why has this change occurred, and how can cinemas remain attractive to audiences?'),
        ('discussion','Some people believe that local festivals should preserve old traditions, while others welcome new forms of entertainment. Discuss both views and give your own opinion.')],
      'Media': [
        ('agree_disagree','News organisations should explain why they select particular stories for publication. To what extent do you agree or disagree?'),
        ('problem_solution','False information can spread quickly in online community groups. What contributes to this, and how can group administrators respond?'),
        ('advantages_disadvantages','Some people rely on newsletters instead of social media for daily news. Do the advantages outweigh the disadvantages?')],
      'Housing': [
        ('discussion','Some people favour high-rise apartment buildings, while others prefer low-rise neighbourhoods. Discuss both views and give your own opinion.'),
        ('problem_solution','In some university towns, students struggle to find affordable accommodation. What are the causes, and what solutions could be considered?'),
        ('agree_disagree','New housing developments should include shared outdoor spaces. To what extent do you agree or disagree?')],
      'Tourism': [
        ('advantages_disadvantages','Some destinations restrict the number of visitors entering popular natural sites each day. Do the advantages outweigh the disadvantages?'),
        ('two_part','More tourists choose to stay in small rural communities. Why is this happening, and what impacts might it have on residents?'),
        ('discussion','Some believe visitors should pay higher entrance fees than local residents at historic sites. Others disagree. Discuss both views and give your own opinion.')],
      'Government': [
        ('agree_disagree','Public libraries should receive more funding to provide digital skills training. To what extent do you agree or disagree?'),
        ('discussion','Some believe governments should fund basic research, while others prefer investments that produce immediate practical results. Discuss both views and give your own opinion.'),
        ('problem_solution','Residents often do not participate in consultations about local projects. Why is participation low, and how could local authorities improve it?')]
    }.items():
      for typ,q in prompts:
        add('ielts/writing_task_2','writing_prompt',source,[q],task=2,exam_module='academic_or_general',topic=topic,question_type=typ,prompt=q+' Give reasons for your answer and include relevant examples.',min_words=250,time_limit_minutes=40,synthetic=True)
    for topic,kind,unit,labels,series in [
      ('Household recycling','line','percent',['2010','2015','2020','2025'],{'North':[22,31,42,55],'South':[35,40,43,49],'East':[15,25,37,51]}),
      ('Library membership by age','bar','members',['2015','2020','2025'],{'Under 18':[1200,1500,1900],'18–39':[2200,2100,2400],'40+':[1800,2300,2700]}),
      ('Commuting choices','bar','percent',['City A','City B','City C'],{'Car':[50,32,40],'Bus':[25,38,30],'Walking/cycling':[25,30,30]}),
      ('Monthly rainfall','line','mm',['Jan','Feb','Mar','Apr','May','Jun'],{'Hilltown':[30,45,60,90,120,140],'Coasttown':[75,65,60,55,50,45]}),
      ('Annual household spending','table','USD',['2012','2018','2024'],{'Housing':[7200,8500,10200],'Food':[3500,4100,4600],'Transport':[2100,2500,2800],'Leisure':[1800,2000,2400]}),
      ('Electric bicycle sales','line','units',['2020','2021','2022','2023','2024'],{'Shop A':[240,310,380,520,650],'Shop B':[380,420,410,450,480]}),
      ('Water use by sector','bar','percent',['2005','2015','2025'],{'Agriculture':[65,60,52],'Industry':[20,23,25],'Households':[15,17,23]}),
      ('Course enrolment','table','students',['Spring','Summer','Autumn'],{'Design':[80,65,110],'Computing':[150,125,175],'Languages':[120,95,135]}),
      ('Sources of library funding','pie','percent',['2010','2025'],{'Government':[60,45],'Donations':[15,25],'Membership':[10,10],'Other':[15,20]}),
      ('Household energy sources','pie','percent',['2000','2025'],{'Gas':[50,35],'Electricity':[30,42],'Oil':[15,8],'Solar/other':[5,15]}),
      ('Online orders by month','line','orders',['Jul','Aug','Sep','Oct','Nov','Dec'],{'Books':[500,540,620,650,700,820],'Electronics':[700,650,620,800,1100,1300]}),
      ('Public facility attendance','bar','visits',['2022','2023','2024'],{'Museum':[12000,15500,19000],'Gallery':[9000,11000,13000],'Sports centre':[20000,19500,22000]})
    ]:
      p=f'The {kind} chart below shows {topic[0].lower()+topic[1:]}.' if kind not in ('table','pie') else f'The {"table" if kind=="table" else "pie charts"} below show'+('s' if kind=='table' else '')+f' information about {topic.lower()}.'
      add('ielts/writing_task_1','writing_prompt',source,[p],task=1,exam_module='academic',topic=topic,question_type=kind,prompt=p+' Summarise the information by selecting and reporting the main features, and make comparisons where relevant.',min_words=150,time_limit_minutes=20,synthetic=True,figure={'kind':kind,'unit':unit,'labels':labels,'series':[{'name':k,'values':v} for k,v in series.items()]},hint_vi='Nêu xu hướng chung và so sánh số liệu nổi bật; không suy đoán nguyên nhân.')
    for title,steps in [
      ('Making recycled paper',['Collect used paper','Remove staples and contaminants','Mix paper with water to form pulp','Screen the pulp','Press and dry the sheets','Cut and package the paper']),
      ('Collecting rainwater for a garden',['Rain falls onto the roof','Gutters carry water to a filter','Filtered water enters a storage tank','A pump sends water to the garden','Excess water flows to a drainage area']),
      ('Preparing dried fruit',['Wash and sort ripe fruit','Slice the fruit evenly','Place slices on drying trays','Dry with warm circulating air','Cool and package the slices']),
      ('Producing reusable glass bottles',['Collect used glass','Sort by colour','Clean and crush the glass','Melt the fragments','Mould new bottles','Cool and inspect the bottles'])]:
      p=f'The diagram below illustrates the process of {title[0].lower()+title[1:]}. Summarise the information by selecting and reporting the main features.'
      add('ielts/writing_task_1','writing_prompt',source,[p],task=1,exam_module='academic',topic=title,question_type='process',prompt=p,min_words=150,time_limit_minutes=20,synthetic=True,figure={'kind':'process','steps':steps},hint_vi='Mô tả thứ tự bước; dùng bị động khi tác nhân không quan trọng.')
    for subj,scenario,points,register in [
      ('Library booking','You reserved a study room at a public library, but it was unavailable when you arrived. Write to the library manager.',['Explain what happened','Describe how it affected your plans','Request a solution'],'formal'),
      ('Visiting a friend','A friend has invited you to spend a weekend in their town. Write to your friend.',['Thank them for the invitation','Suggest activities you could do','Ask about travel arrangements'],'informal'),
      ('Work training','Your workplace offers a course that you would like to attend. Write to your supervisor.',['Explain why the course interests you','Describe how it could benefit your team','Ask for permission to attend'],'semi_formal'),
      ('Neighbourhood event','You helped organise a community event and want to thank a neighbour. Write to your neighbour.',['Describe the event','Explain how their help made a difference','Invite them to another activity'],'informal'),
      ('Accommodation repair','You have noticed a problem with the heating system in your rented apartment. Write to your landlord.',['Describe the problem','Explain its impact','Ask for a repair appointment'],'semi_formal'),
      ('Course information','You are considering an evening language course. Write to the course coordinator.',['Explain your learning goals','Ask about class times and fees','Request information about placement tests'],'formal'),
      ('Lost item','You left an item on a coach during a recent trip. Write to the transport company.',['Describe the trip','Describe the item','Ask how you can retrieve it'],'formal'),
      ('Changing plans','You cannot attend a family gathering you had agreed to join. Write to a relative.',['Apologise','Explain why your plans changed','Suggest another time to meet'],'informal')]:
      p=scenario+' In your letter: '+ '; '.join(points)+'.'
      add('ielts/writing_task_1','writing_prompt',source,[p],task=1,exam_module='general',topic=subj,question_type='letter',prompt=p,bullet_points=points,register=register,min_words=150,time_limit_minutes=20,synthetic=True)
    # Explicit original grammar items: finite contexts rather than random permutations.
    groups=[
    ('subject_verb_agreement','A2','Chủ ngữ số ít ngôi thứ ba ở hiện tại đơn đi với động từ thêm s/es.',[
    ('The library ___ at nine every morning.','opens','open','opening'),('My brother ___ the bus to work.','takes','take','taking'),('The museum ___ free tours on Fridays.','offers','offer','offering'),('This machine ___ less electricity than the old one.','uses','use','using'),('The new policy ___ small businesses.','affects','affect','affecting'),('Each participant ___ a registration form.','receives','receive','receiving')]),
    ('subject_verb_agreement','B1','Chủ ngữ số nhiều đi với dạng động từ nguyên mẫu ở hiện tại đơn.',[
    ('These measures ___ households reduce waste.','help','helps','helping'),('Many residents ___ public transport.','prefer','prefers','preferring'),('The results ___ a clear improvement.','show','shows','showing'),('Several factors ___ the final decision.','influence','influences','influencing'),('Both options ___ careful consideration.','require','requires','requiring'),('Most students ___ feedback regularly.','receive','receives','receiving')]),
    ('articles','A2','Dùng a trước âm phụ âm, an trước âm nguyên âm khi nói đến một danh từ đếm được số ít chưa xác định.',[
    ('She is ___ architect.','an','a','any'),('He bought ___ bicycle yesterday.','a','an','any'),('We need ___ umbrella.','an','a','any'),('It took ___ hour to finish.','an','a','any'),('They found ___ European supplier.','a','an','any'),('He gave me ___ useful suggestion.','a','an','any')]),
    ('past_simple','A2','Mốc thời gian đã kết thúc: dùng quá khứ đơn.',[
    ('The council ___ the new centre yesterday.','opened','opens','opening'),('Last year, the company ___ its office.','moved','moves','moving'),('We ___ the exhibition last Saturday.','visited','visit','visiting'),('In 2018, the town ___ a cycle lane.','built','builds','building'),('She ___ the course two months ago.','completed','completes','completing'),('The school ___ the project last week.','launched','launches','launching')]),
    ('modal_verbs','B1','Sau động từ khuyết thiếu như should, must, can, might, dùng động từ nguyên mẫu không to.',[
    ('The government should ___ public transport.','improve','improves','to improve'),('Schools can ___ access to books.','expand','expands','to expand'),('We must ___ the deadline.','meet','meets','to meet'),('This change might ___ costs.','reduce','reduces','to reduce'),('Residents could ___ their suggestions online.','submit','submits','to submit'),('Companies should ___ personal information.','protect','protects','to protect')]),
    ('passive_voice','B1','Câu bị động dùng be + quá khứ phân từ; chọn be theo thì và chủ ngữ.',[
    ('The forms are ___ every Friday.','checked','check','checking'),('The bridge was ___ in 2010.','completed','complete','completing'),('The containers are ___ before reuse.','washed','wash','washing'),('The documents were ___ yesterday.','signed','sign','signing'),('The samples will be ___ tomorrow.','tested','test','testing'),('The results have been ___ online.','published','publish','publishing')]),
    ('conditionals','B2','Điều kiện loại 3: if + had + quá khứ phân từ; mệnh đề chính would have + quá khứ phân từ.',[
    ('If we had left earlier, we ___ the train.','would have caught','will catch','would catch'),('If she had checked the form, she ___ the mistake.','would have noticed','will notice','would notice'),('If they had planned better, they ___ less money.','would have spent','will spend','would spend'),('If I had known, I ___ you.','would have called','will call','would call'),('If the team had practised, it ___ better.','would have performed','will perform','would perform'),('If he had saved the file, he ___ his work.','would not have lost','will not lose','would not lose')]),
    ('relative_clauses','B1','Dùng whose để chỉ quan hệ sở hữu trong mệnh đề quan hệ.',[
    ('The student ___ laptop broke borrowed mine.','whose','who','which'),('The company ___ offices flooded moved temporarily.','whose','who','which'),('The writer ___ book won the award attended the ceremony.','whose','who','which'),('The neighbour ___ garden was damaged contacted the council.','whose','who','which'),('The researcher ___ findings were published gave a lecture.','whose','who','which')]),
    ('prepositions','B1','Ghi nhớ giới từ cố định đi với từng động từ hoặc tính từ.',[
    ('She is responsible ___ the budget.','for','on','at'),('They depend ___ public funding.','on','at','for'),('He is interested ___ renewable energy.','in','on','at'),('The outcome depends ___ several factors.','on','in','to'),('We apologise ___ the delay.','for','to','at'),('The project focuses ___ rural communities.','on','at','to')]),
    ('inversion','C1','Sau cụm phủ định/giới hạn đứng đầu câu, dùng đảo ngữ trợ động từ + chủ ngữ.',[
    ('Never ___ such a rapid change before.','have we seen','we have seen','we saw'),('Rarely ___ such a clear result.','do we obtain','we obtain','we do obtain'),('Not until Monday ___ the results.','did they receive','they received','they receive'),('Seldom ___ in this area.','does it snow','it snows','it does snow')]),
    ('parallel_structure','C1','Các thành phần song song cần thống nhất cấu trúc ngữ pháp.',[
    ('The plan aims to reduce costs, improve safety and ___ efficiency.','increase','increasing','increased'),('The job requires collecting data, checking figures and ___ reports.','writing','write','written'),('The course teaches students to analyse evidence, develop arguments and ___ clearly.','write','writing','written')])]
    for category,level,why,items in groups:
      for j,(q,a,b,c) in enumerate(items):
        opts=[a,b,c]; k=j%3;opts=opts[k:]+opts[:k]
        add('grammar/grammar_exercises','grammar_exercise',source,[q],category=category,level=level,question=q,options=opts,answer=a,explanation_vi=why,synthetic=True)
    for bad,good,cat,why in [
      ('Many people believes education is important.','Many people believe education is important.','subject_verb_agreement','People là chủ ngữ số nhiều, dùng believe.'),
      ('The number of commuters have increased.','The number of commuters has increased.','subject_verb_agreement','The number of là chủ ngữ số ít.'),
      ('The city has built a new bridge last year.','The city built a new bridge last year.','tense','Last year là thời gian đã kết thúc.'),
      ('There are too much cars in the centre.','There are too many cars in the centre.','quantifiers','Cars đếm được số nhiều, dùng many.'),
      ('She gave me several useful advices.','She gave me several useful pieces of advice.','uncountable_nouns','Advice không đếm được; dùng pieces of advice.'),
      ('It is important to discuss about this issue.','It is important to discuss this issue.','preposition','Discuss là ngoại động từ, không dùng about ở đây.'),
      ('The policy could improves safety.','The policy could improve safety.','modal_verbs','Sau could dùng động từ nguyên mẫu.'),
      ('The project was complete by the team yesterday.','The project was completed by the team yesterday.','passive_voice','Bị động dùng was + quá khứ phân từ.'),
      ('Although the price was high, but we bought it.','Although the price was high, we bought it.','conjunction','Không dùng but cùng although trong cấu trúc này.'),
      ('The chart show a steady increase.','The chart shows a steady increase.','subject_verb_agreement','Chart số ít; dùng shows.'),
      ('The percentage increased from 20% at 40%.','The percentage increased from 20% to 40%.','preposition','Cấu trúc from ... to ... diễn tả khoảng biến đổi.'),
      ('If I would have more time, I would volunteer.','If I had more time, I would volunteer.','conditionals','Điều kiện loại 2: if + quá khứ đơn.'),
      ('The proposal is more cheaper than the alternative.','The proposal is cheaper than the alternative.','comparatives','Không dùng more trước cheaper.'),
      ('The facilities available to students is useful.','The facilities available to students are useful.','subject_verb_agreement','Facilities là số nhiều.'),
      ('Despite of the rain, the event continued.','Despite the rain, the event continued.','preposition','Despite không đi kèm of.'),
      ('The population rose significant in 2020.','The population rose significantly in 2020.','adverbs','Dùng trạng từ significantly bổ nghĩa động từ rose.'),
      ('This is one of the most effective solution.','This is one of the most effective solutions.','plural_nouns','One of + danh từ số nhiều.'),
      ('The data illustrates three different trends.','The data illustrate three different trends.','subject_verb_agreement','Trong văn phong học thuật coi data là số nhiều; cách dùng số ít cũng có trong tiếng Anh hiện đại.'),
      ('The school provides students useful resources.','The school provides students with useful resources.','preposition','Provide someone with something.'),
      ('He suggested to introduce a new scheme.','He suggested introducing a new scheme.','gerund','Suggest + V-ing.')]:
      # data illustrates is acceptable in modern usage: do not present it as an error
      if bad.startswith('The data illustrates'): continue
      add('grammar/error_correction','error_correction',source,[bad,good],incorrect=bad,correct=good,category=cat,explanation_vi=why,synthetic=True)
    for a,b in [
      ('Chính phủ nên đầu tư vào giao thông công cộng.','The government should invest in public transport.'),
      ('Giá nhà đã tăng đáng kể trong mười năm qua.','House prices have increased significantly over the past ten years.'),
      ('Nhiều người làm việc tại nhà để tiết kiệm thời gian.','Many people work from home to save time.'),
      ('Biểu đồ cho thấy sự giảm dần về lượng nước tiêu thụ.','The chart shows a gradual decrease in water consumption.'),
      ('Mặc dù chi phí cao, dự án vẫn tiếp tục.','Although the costs were high, the project continued.'),
      ('Nếu có thêm thời gian, tôi sẽ tham gia hoạt động tình nguyện.','If I had more time, I would volunteer.'),
      ('Giáo dục có thể giúp giảm bất bình đẳng.','Education can help reduce inequality.'),
      ('Thành phố này cần nhiều không gian xanh hơn.','This city needs more green spaces.'),
      ('Năng lượng tái tạo đóng vai trò quan trọng trong nền kinh tế.','Renewable energy plays an important role in the economy.'),
      ('Tỷ lệ học sinh đi xe buýt tăng từ 20% lên 35%.','The proportion of pupils travelling by bus rose from 20% to 35%.'),
      ('Các doanh nghiệp nhỏ thường gặp khó khăn khi thuê nhân viên.','Small businesses often struggle to recruit employees.'),
      ('Cần có thêm nghiên cứu trước khi đưa ra quyết định.','Further research is needed before a decision is made.'),
      ('Một số người cho rằng công nghệ làm giảm sự tương tác trực tiếp.','Some people argue that technology reduces face-to-face interaction.'),
      ('Thư viện mới được mở vào tháng trước.','The new library was opened last month.'),
      ('Chất lượng dịch vụ quan trọng hơn giá cả đối với một số khách hàng.','Service quality is more important than price to some customers.'),
      ('Ngày càng có nhiều người lựa chọn phương tiện thân thiện với môi trường.','An increasing number of people are choosing environmentally friendly transport.')]:
      add('practice/translation_vi_en','translation',source,[a,b],sentence_vi=a,accepted_answers=[b],grading='reference_only',synthetic=True)
    for a,b in [
      ('The number of passengers increased sharply.','There was a sharp increase in the number of passengers.'),
      ('The council built a new bridge in 2020.','A new bridge was built by the council in 2020.'),
      ('Although rents are high, many students live in the city.','Despite high rents, many students live in the city.'),
      ('The two towns have similar population sizes.','The populations of the two towns are roughly the same size.'),
      ('The cost fell gradually over the period.','There was a gradual decline in the cost over the period.'),
      ('People often use bicycles because they are inexpensive.','The low cost of bicycles is a common reason people use them.'),
      ('The company introduced the system to reduce delays.','The company introduced the system in order to reduce delays.'),
      ('The results suggest that the policy was effective.','The findings indicate that the policy worked.'),
      ('The survey included more women than men.','Women outnumbered men in the survey.'),
      ('It is difficult for some residents to access healthcare.','Some residents face difficulties accessing healthcare.'),
      ('The percentage remained unchanged between 2015 and 2020.','The percentage was stable from 2015 to 2020.'),
      ('The project will benefit both employers and employees.','Both employers and employees will benefit from the project.')]:
      add('practice/paraphrasing','paraphrase',source,[a,b],sentence=a,accepted_answers=[b],grading='reference_only',synthetic=True)
