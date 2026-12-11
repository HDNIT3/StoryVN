import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { AuthorChaptersListView } from '../../../features/author/components/chapters/AuthorChaptersListView';
import { AuthorNewChapterView } from '../../../features/author/components/chapters/AuthorNewChapterView';
import { AuthorEditChapterView } from '../../../features/author/components/chapters/AuthorEditChapterView';
import { ChapterRichTextEditor } from '../../../features/author/components/chapters/ChapterRichTextEditor';
import { ChapterActionModal } from '../../../features/admin/components/chapters/ChapterActionModal';
const root=createRoot(document.getElementById('root'));
let key=0;
window.scenario={};window.events=[];
function Editor(){const [value,setValue]=React.useState(window.scenario.content||'');return <ChapterRichTextEditor content={value} disabled={window.scenario.disabled} onChange={(html,count)=>{window.latest={html,count};setValue(html)}}/>}
window.show=value=>{window.scenario=value;window.events=[];window.latest=null;flushSync(()=>root.render(<React.Fragment key={++key}>{value.mode==='list'?<AuthorChaptersListView/>:value.mode==='edit'?<AuthorEditChapterView chapterId="chapter-qa"/>:value.mode==='editor'?<Editor/>:value.mode==='hide'?<ChapterActionModal isOpen actionType="HIDE" chapter={{_id:'c',chapterNumber:3,title:'Ba',status:'PUBLISHED'}} onClose={()=>{}} onSubmit={async()=>{}}/>:<AuthorNewChapterView/>}</React.Fragment>));};
window.ready=true;
